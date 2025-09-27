// Main application class
class KeyboardSoundInstrument {
    constructor() {
        // State
        this.ws = null;
        this.audioContext = null;
        this.sounds = new Map(); // soundId -> AudioBuffer
        this.soundsMetadata = new Map(); // soundId -> sound metadata
        this.layouts = new Map(); // layoutId -> layout
        this.combos = new Map(); // comboId -> combo
        this.currentLayoutId = null;
        this.loadingProgress = { loaded: 0, total: 0 };
        
        // Combo recording state
        this.isRecordingCombo = false;
        this.comboSequence = []; // Array of steps, each step can have multiple simultaneous keys
        this.comboTimeout = null;
        this.currentStep = new Set(); // Keys pressed in current step
        this.stepStartTime = null;
        this.stepNewKeys = new Set(); // Keys that were newly pressed in current step (not carried over)
        
        // Combo detection state
        this.activeComboMatches = new Map(); // comboId -> match state { currentStepIndex, lastMatchTime, waitingForKeyRelease }
        this.pressedKeys = new Set(); // currently pressed keys
        this.comboStepTimeout = null;
        
        // Gamepad state
        this.gamepadIndex = -1;
        this.gamepadButtonStates = {};
        this.pressedGamepadButtons = new Set();
        
        // Sound debouncing state
        this.playingSounds = new Map(); // soundId -> { endTime, source }
        this.soundCooldowns = new Map(); // soundId -> cooldownEndTime
        this.inputCooldowns = new Map(); // input -> cooldownEndTime (for preventing spam inputs)
        this.SOUND_BUFFER_MS = 200;
        
        // Recording state
        this.isRecording = false;
        this.mediaRecorder = null;
        this.recordedChunks = [];
        this.recordedAudioBuffer = null;
        this.recordedBlob = null;
        this.recordingStartTime = null;
        this.recordingTimer = null;
        this.playbackAudio = null;
        this.playbackStartTime = null;
        this.playbackTimer = null;
        this.trimStart = 0;
        this.trimEnd = 1;
        
        // Live visualization state
        this.liveAnalyser = null;
        this.liveVisualizationTimer = null;
        this.liveDataArray = null;
        
        // Initialize
        this.init();
    }
    
    async init() {
        console.log('Initializing TeleHelm / HumanFPV...');
        
        // Initialize audio context
        await this.initAudioContext();
        
        // Setup event listeners
        this.setupEventListeners();
        
        // Connect to WebSocket
        this.connectWebSocket();
        
        // Start gamepad polling
        this.startGamepadPolling();
        
        console.log('Initialization complete');
    }
    
    async initAudioContext() {
        try {
            this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
            
            // Resume audio context on user interaction
            if (this.audioContext.state === 'suspended') {
                document.addEventListener('click', () => {
                    this.audioContext.resume();
                }, { once: true });
                
                document.addEventListener('keydown', () => {
                    this.audioContext.resume();
                }, { once: true });
            }
            
            console.log('Audio context initialized');
        } catch (err) {
            console.error('Failed to initialize audio context:', err);
        }
    }
    
    setupEventListeners() {
        // Global escape key handler for modals
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                this.handleEscapeKey();
            }
        });
        
        // Keyboard events
        document.addEventListener('keydown', (e) => this.handleKeyDown(e));
        document.addEventListener('keyup', (e) => this.handleKeyUp(e));
        
        // Prevent default browser shortcuts when app is focused (but not when using form elements)
        document.addEventListener('keydown', (e) => {
            // Don't prevent default if focus is on form elements
            const isFormElement = document.activeElement.matches('select, input, textarea, button, [contenteditable]');
            const isInHeaderControls = document.activeElement.closest('.header-controls');
            
            if (!isFormElement && !isInHeaderControls && 
                (document.activeElement === document.body || 
                 document.activeElement.closest('#app'))) {
                
                // Be extra aggressive with Ctrl combinations to prevent browser interference
                if (e.ctrlKey || e.metaKey || e.code.includes('Control') || e.code.includes('Meta')) {
                    console.log('🚫 Preventing default for Ctrl/Cmd combination:', e.code, e.ctrlKey, e.metaKey);
                    e.preventDefault();
                    e.stopPropagation();
                } else {
                    e.preventDefault();
                }
            }
        });
        
        // Focus management - only focus body when clicking on non-interactive elements
        document.addEventListener('click', (e) => {
            // Don't refocus if clicking on form elements, buttons, dropdowns, or other interactive elements
            const isInteractiveElement = e.target.matches('select, option, input, button, a, [tabindex], [contenteditable]') ||
                                        e.target.closest('.header-controls') ||
                                        e.target.closest('.modal') ||
                                        e.target.closest('.combo-controls') ||
                                        e.target.closest('.upload-section');
            
            if (!isInteractiveElement) {
                document.body.focus();
            }
        });
        
        // Layout switcher
        const layoutSelect = document.getElementById('layout-select');
        layoutSelect.addEventListener('change', (e) => {
            this.switchLayout(e.target.value);
        });
        
        
        // Sound upload
        const soundUpload = document.getElementById('sound-upload');
        soundUpload.addEventListener('change', (e) => {
            this.handleSoundUpload(e.target.files);
        });
        
        // Virtual keyboard clicks
        document.addEventListener('click', (e) => {
            if (e.target.classList.contains('key')) {
                this.handleVirtualKeyClick(e.target, e);
            }
        });
        
        // Virtual keyboard right-clicks for assignment
        document.addEventListener('contextmenu', (e) => {
            if (e.target.classList.contains('key')) {
                e.preventDefault();
                this.openAssignmentModal('keyboard', e.target.dataset.code);
            }
        });
        
        // Virtual gamepad clicks
        document.addEventListener('click', (e) => {
            if (e.target.classList.contains('gamepad-button') || 
                e.target.classList.contains('dpad-button')) {
                this.handleVirtualGamepadClick(e.target, e);
            } else if (e.target.classList.contains('stick-direction')) {
                this.handleStickDirectionClick(e.target, e);
            }
        });
        
        // Virtual gamepad right-clicks for assignment
        document.addEventListener('contextmenu', (e) => {
            if (e.target.classList.contains('gamepad-button') || 
                e.target.classList.contains('dpad-button')) {
                e.preventDefault();
                this.openAssignmentModal('gamepad', e.target.dataset.button);
            } else if (e.target.classList.contains('stick-direction')) {
                e.preventDefault();
                this.openAssignmentModal('stick', e.target.dataset.stickInput);
            }
        });
        
        // Combo controls
        document.getElementById('combo-sequence').addEventListener('click', () => {
            if (!this.isRecordingCombo) {
                this.startComboRecording();
            }
        });
        
        document.getElementById('clear-combo').addEventListener('click', () => {
            this.clearCombo();
        });
        
        document.getElementById('save-combo').addEventListener('click', () => {
            this.saveCombo();
        });
        
        // Modal controls
        document.getElementById('close-modal').addEventListener('click', () => {
            this.closeAssignmentModal();
        });
        
        document.getElementById('clear-mapping-btn').addEventListener('click', () => {
            this.clearKeyMapping();
        });
        
        document.addEventListener('click', (e) => {
            if (e.target.id === 'assignment-modal') {
                this.closeAssignmentModal();
            }
        });
        
        // Layout management
        document.getElementById('new-layout-btn').addEventListener('click', () => {
            this.openLayoutModal();
        });
        
        document.getElementById('duplicate-layout-btn').addEventListener('click', () => {
            this.duplicateCurrentLayout();
        });
        
        document.getElementById('close-layout-modal').addEventListener('click', () => {
            this.closeLayoutModal();
        });
        
        // Header layout management buttons
        document.getElementById('new-layout-header-btn').addEventListener('click', () => {
            this.shouldReopenManagementModal = false; // Don't reopen management modal
            this.openLayoutModal();
        });
        
        document.getElementById('manage-layouts-header-btn').addEventListener('click', () => {
            this.openLayoutManagementModal();
        });
        
        document.getElementById('close-layout-management-modal').addEventListener('click', () => {
            this.closeLayoutManagementModal();
        });
        
        document.getElementById('cancel-layout').addEventListener('click', () => {
            this.closeLayoutModal();
        });
        
        document.getElementById('layout-form').addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveNewLayout();
        });
        
        document.addEventListener('click', (e) => {
            if (e.target.id === 'layout-modal') {
                this.closeLayoutModal();
            } else if (e.target.id === 'layout-management-modal') {
                this.closeLayoutManagementModal();
            }
        });
        
        // Sound drag and drop
        this.setupDragAndDrop();
        
        // Recording modal
        document.getElementById('record-audio-btn').addEventListener('click', () => {
            this.openRecordingModal();
        });
        
        document.getElementById('close-recording-modal').addEventListener('click', () => {
            this.closeRecordingModal();
        });

        // Edit combo modal controls
        document.getElementById('close-edit-combo-modal').addEventListener('click', () => {
            this.closeEditComboModal();
        });
        
        document.getElementById('cancel-edit-combo').addEventListener('click', () => {
            this.closeEditComboModal();
        });
        
        document.getElementById('save-edit-combo').addEventListener('click', () => {
            this.saveEditCombo();
        });

        // Edit sound modal controls
        document.getElementById('close-edit-sound-modal').addEventListener('click', () => {
            this.closeEditSoundModal();
        });
        
        document.getElementById('cancel-edit-sound').addEventListener('click', () => {
            this.closeEditSoundModal();
        });
        
        document.getElementById('save-edit-sound').addEventListener('click', () => {
            this.saveEditSound();
        });
        
        document.addEventListener('click', (e) => {
            if (e.target.id === 'recording-modal') {
                this.closeRecordingModal();
            }
        });
        
        // Recording page event listeners
        this.setupRecordingEventListeners();
        
        // Search functionality
        this.setupSearchEventListeners();
    }
    
    connectWebSocket() {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const host = window.location.hostname;
        // Always use port 3001 for the backend WebSocket server
        const port = '3001';
        const wsUrl = `${protocol}//${host}:${port}`;
        
        console.log('Connecting to WebSocket:', wsUrl);
        this.updateConnectionStatus('connecting');
        
        this.ws = new WebSocket(wsUrl);
        
        this.ws.onopen = () => {
            console.log('WebSocket connected');
            this.updateConnectionStatus('connected');
        };
        
        this.ws.onmessage = (event) => {
            const message = JSON.parse(event.data);
            console.log('📡 WebSocket message received:', message.type, message);
            this.handleWebSocketMessage(message);
        };
        
        this.ws.onclose = () => {
            console.log('WebSocket disconnected');
            this.updateConnectionStatus('disconnected');
            
            // Attempt to reconnect after 3 seconds
            setTimeout(() => {
                this.connectWebSocket();
            }, 3000);
        };
        
        this.ws.onerror = (error) => {
            console.error('WebSocket error:', error);
            this.updateConnectionStatus('disconnected');
        };
    }
    
    async handleWebSocketMessage(message) {
        switch (message.type) {
            case 'initial_data':
                await this.handleInitialData(message);
                break;
                
            case 'play_sound':
                console.log('Received play_sound message:', message.sound_id);
                this.playSound(message.sound_id);
                this.visualFeedback(message.input_type, message.key);
                break;
                
            case 'sound_added':
                console.log('🔊 Received sound_added WebSocket message:', message.sound);
                this.soundsMetadata.set(message.sound.id, message.sound);
                await this.loadSound(message.sound);
                this.updateSoundLibrary();
                console.log('🔊 Sound processing complete. Total sounds:', this.sounds.size);
                break;
                
            case 'sound_deleted':
                this.sounds.delete(message.sound_id);
                this.soundsMetadata.delete(message.sound_id);
                this.updateSoundLibrary();
                console.log('Sound deleted via WebSocket:', message.sound_id);
                break;
                
            case 'sound_updated':
                // Update sound metadata
                this.soundsMetadata.set(message.sound.id, message.sound);
                this.updateSoundLibrary();
                this.updateVirtualInterface(); // Update tooltips with new sound names
                console.log('Sound updated via WebSocket:', message.sound.id, message.sound.name);
                break;
                
            case 'layout_changed':
                this.currentLayoutId = message.layout_id;
                this.updateLayoutUI();
                break;
                
            case 'layout_updated':
                this.layouts.set(message.layout.id, message.layout);
                this.updateLayoutUI();
                this.updateVirtualInterface();
                this.updateLayoutManagementUI();
                console.log('Layout updated via WebSocket:', message.layout.id);
                break;
                
            case 'combo_updated':
                this.combos.set(message.combo.id, message.combo);
                this.updateComboList();
                break;
                
            case 'combo_deleted':
                this.combos.delete(message.combo_id);
                this.updateComboList();
                break;
                
                
            case 'layout_deleted':
                this.layouts.delete(message.layout_id);
                this.updateLayoutUI();
                this.updateLayoutManagementUI();
                console.log('Layout deleted via WebSocket:', message.layout_id);
                break;
        }
    }
    
    async handleInitialData(data) {
        console.log('Received initial data:', data);
        
        // Set app state
        this.currentLayoutId = data.app_state.current_layout_id;
        console.log('Current layout ID:', this.currentLayoutId);
        
        // Load layouts
        data.layouts.forEach(layout => {
            this.layouts.set(layout.id, layout);
        });
        
        // Load combos
        console.log('Loading combos:', data.combos.length, 'combos found');
        data.combos.forEach(combo => {
            console.log('Loading combo:', combo.id, 'sequence:', combo.sequence.map(s => s.code).join('→'));
            this.combos.set(combo.id, combo);
        });
        
        
        // Load sounds
        this.loadingProgress.total = data.sounds.length;
        
        if (data.sounds.length > 0) {
            document.getElementById('loading-progress').style.display = 'block';
            this.updateLoadingProgress();
            
            for (const sound of data.sounds) {
                this.soundsMetadata.set(sound.id, sound);
                await this.loadSound(sound);
            }
        } else {
            // Ensure loading progress stays hidden when no sounds
            document.getElementById('loading-progress').style.display = 'none';
        }
        
        // Update UI
        this.updateLayoutUI();
        this.updateSoundLibrary();
        this.updateComboList();
        this.updateVirtualInterface();
        this.updateLayoutManagementUI();
        
    }
    
    async loadSound(soundData) {
        try {
            console.log(`Loading sound: ${soundData.filename} (${soundData.file_path})`);
            const response = await fetch(`/uploads/${soundData.file_path}`);
            
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }
            
            const arrayBuffer = await response.arrayBuffer();
            console.log(`Fetched ${soundData.filename}: ${arrayBuffer.byteLength} bytes`);
            
            const audioBuffer = await this.audioContext.decodeAudioData(arrayBuffer);
            console.log(`Decoded ${soundData.filename}: ${audioBuffer.duration}s, ${audioBuffer.sampleRate}Hz, ${audioBuffer.numberOfChannels}ch`);
            
            this.sounds.set(soundData.id, audioBuffer);
            this.loadingProgress.loaded++;
            this.updateLoadingProgress();
            
            console.log(`✅ Successfully loaded sound: ${soundData.filename}`);
        } catch (err) {
            console.error(`❌ Failed to load sound ${soundData.filename}:`, err);
            console.error('Sound data:', soundData);
        }
    }
    
    async playSound(soundId) {
        console.log('playSound called with:', soundId);
        if (!soundId) {
            console.log('No soundId provided');
            return;
        }
        if (!this.sounds.has(soundId)) {
            console.log('Sound not found in sounds map:', soundId, 'Available sounds:', Array.from(this.sounds.keys()));
            return;
        }

        const now = Date.now();
        
        // Check if sound is currently playing
        if (this.playingSounds.has(soundId)) {
            const playingInfo = this.playingSounds.get(soundId);
            if (now < playingInfo.endTime) {
                console.log('Sound still playing, ignoring repeat request:', soundId);
                return;
            } else {
                // Sound finished playing, clean up
                this.playingSounds.delete(soundId);
            }
        }
        
        // Check if sound is in cooldown period
        if (this.soundCooldowns.has(soundId)) {
            const cooldownEnd = this.soundCooldowns.get(soundId);
            if (now < cooldownEnd) {
                console.log('Sound in cooldown period, ignoring request:', soundId, 'cooldown ends in:', cooldownEnd - now, 'ms');
                return;
            } else {
                // Cooldown expired, clean up
                this.soundCooldowns.delete(soundId);
            }
        }
        
        try {
            // Ensure audio context is running (important for mobile/Android)
            if (this.audioContext.state === 'suspended') {
                console.log('Resuming audio context for mobile compatibility');
                await this.audioContext.resume();
            }
            
            const audioBuffer = this.sounds.get(soundId);
            console.log('Playing sound:', soundId, 'duration:', audioBuffer.duration);
            
            const source = this.audioContext.createBufferSource();
            source.buffer = audioBuffer;
            source.connect(this.audioContext.destination);
            
            // Calculate when sound will end
            const soundDuration = audioBuffer.duration * 1000; // Convert to milliseconds
            const soundEndTime = now + soundDuration;
            
            // Track the playing sound
            this.playingSounds.set(soundId, {
                endTime: soundEndTime,
                source: source
            });
            
            // Set up cleanup when sound finishes
            source.onended = () => {
                console.log('Sound finished playing:', soundId);
                this.playingSounds.delete(soundId);
                
                // Start cooldown period
                const cooldownEnd = Date.now() + this.SOUND_BUFFER_MS;
                this.soundCooldowns.set(soundId, cooldownEnd);
                
                // Clean up cooldown after buffer period
                setTimeout(() => {
                    this.soundCooldowns.delete(soundId);
                }, this.SOUND_BUFFER_MS);
            };
            
            source.start();
            
        } catch (err) {
            console.error('Failed to play sound:', err);
            // Clean up on error
            this.playingSounds.delete(soundId);
        }
    }
    
    shouldRepeatSound(soundId) {
        const now = Date.now();
        
        // Check if sound is currently playing
        if (this.playingSounds.has(soundId)) {
            const playingInfo = this.playingSounds.get(soundId);
            if (now < playingInfo.endTime) {
                // Sound is still playing, don't repeat yet
                return false;
            } else {
                // Sound finished playing, clean up and allow repeat
                this.playingSounds.delete(soundId);
                return true;
            }
        }
        
        // Check if sound is in cooldown period
        if (this.soundCooldowns.has(soundId)) {
            const cooldownEnd = this.soundCooldowns.get(soundId);
            if (now < cooldownEnd) {
                // Still in cooldown, don't repeat
                return false;
            } else {
                // Cooldown expired, clean up and allow repeat
                this.soundCooldowns.delete(soundId);
                return true;
            }
        }
        
        // No restrictions, allow repeat
        return true;
    }
    
    handleKeyDown(e) {
        // Block keyboard capture when typing in text fields or when modals are open
        if (this.shouldBlockKeyboardCapture()) {
            return;
        }
        
        const timestamp = Date.now();
        
        // Debug Ctrl key combinations
        if (e.code.includes('Control') || e.ctrlKey) {
            console.log('🎛️ Ctrl key event:', {
                code: e.code,
                ctrlKey: e.ctrlKey,
                shiftKey: e.shiftKey,
                altKey: e.altKey,
                metaKey: e.metaKey,
                currentPressed: Array.from(this.pressedKeys),
                timestamp: timestamp
            });
        }
        
        // Track pressed keys BEFORE handling combo recording
        const wasAlreadyPressed = this.pressedKeys.has(e.code);
        this.pressedKeys.add(e.code);
        
        console.log('🔑 Key tracking:', {
            code: e.code,
            wasAlreadyPressed,
            allPressed: Array.from(this.pressedKeys),
            isRecording: this.isRecordingCombo,
            timestamp: timestamp
        });
        
        // Handle combo recording
        if (this.isRecordingCombo) {
            this.handleComboKeyDown(e.code);
            return;
        }
        
        // For key repeat: only play sound on initial press OR if key was already pressed but sound finished
        if (!wasAlreadyPressed) {
            // Initial key press
            // Check for combo match
            console.log('Checking for combo matches before individual key mapping');
            if (this.checkComboMatch()) {
                console.log('Combo matched, skipping individual key sound');
                return;
            }
            console.log('No combo matched, proceeding with individual key sound');
            
            // Play mapped sound
            const soundId = this.getMappedSound(e.code);
            console.log('Key pressed:', e.code, 'mapped to sound:', soundId);
            if (soundId) {
                console.log('Sending input event for sound:', soundId);
                this.sendInputEvent('key_press', e.code, soundId, 'keyboard');
            } else {
                console.log('No sound mapped for key:', e.code);
            }
        } else {
            // Key repeat - check if we should replay the sound
            const soundId = this.getMappedSound(e.code);
            if (soundId && this.shouldRepeatSound(soundId)) {
                console.log('Key repeat - replaying sound:', soundId);
                this.sendInputEvent('key_press', e.code, soundId, 'keyboard');
            }
        }
        
        // Visual feedback
        this.setKeyActive(e.code, true);
    }
    
    handleKeyUp(e) {
        // Block keyboard capture when typing in text fields or when modals are open
        if (this.shouldBlockKeyboardCapture()) {
            return;
        }
        
        // Remove from pressed keys set
        this.pressedKeys.delete(e.code);
        
        // Handle combo recording
        if (this.isRecordingCombo) {
            this.handleComboKeyUp(e.code);
        }
        
        // Check for combo matches on key release (important for sequential patterns)
        if (!this.isRecordingCombo) {
            console.log('Checking combo matches on key release');
            this.checkComboMatch();
        }
        
        // Visual feedback
        this.setKeyActive(e.code, false);
    }
    
    handleVirtualKeyClick(keyElement, event) {
        const code = keyElement.dataset.code;
        const key = keyElement.dataset.key;
        
        // Check if Ctrl+click for assignment
        if (event.ctrlKey || event.metaKey) {
            this.openAssignmentModal('keyboard', code);
            return;
        }
        
        // Simulate key press for combo detection
        this.pressedKeys.add(code);
        
        // Handle combo recording
        if (this.isRecordingCombo) {
            this.handleComboKeyDown(code);
            // Remove from pressed keys after recording
            setTimeout(() => this.pressedKeys.delete(code), 50);
            return;
        }
        
        // For virtual clicks, we need to check combos differently
        // because virtual clicks don't maintain pressed state like real keyboard
        console.log('Virtual click - checking combos with pressed keys:', Array.from(this.pressedKeys));
        
        // First check if this completes any active combo sequences
        if (this.checkComboMatch()) {
            console.log('Virtual click triggered combo');
            // Remove from pressed keys
            setTimeout(() => this.pressedKeys.delete(code), 50);
            return;
        }
        
        // Also check if this could start a new combo sequence
        this.checkComboMatch(); // This will update match states
        console.log('Virtual click - no combo completed, but may have started one');
        
        // Play mapped sound
        const soundId = this.getMappedSound(code);
        if (soundId) {
            this.sendInputEvent('key_press', code, soundId, 'keyboard');
        }
        
        // Visual feedback
        this.setKeyActive(code, true);
        setTimeout(() => {
            this.setKeyActive(code, false);
            this.pressedKeys.delete(code);
        }, 150);
    }
    
    handleVirtualGamepadClick(buttonElement, event) {
        const button = buttonElement.dataset.button;
        const name = buttonElement.dataset.name;
        
        // Check if Ctrl+click for assignment
        if (event.ctrlKey || event.metaKey) {
            this.openAssignmentModal('gamepad', button);
            return;
        }
        
        // Play mapped sound
        const soundId = this.getMappedSound(button, 'gamepad');
        if (soundId) {
            this.sendInputEvent('button_press', button, soundId, 'gamepad');
        }
        
        // Visual feedback
        this.setGamepadButtonActive(button, true);
        setTimeout(() => this.setGamepadButtonActive(button, false), 150);
    }
    
    handleStickDirectionClick(directionElement, event) {
        const stickInput = directionElement.dataset.stickInput;
        const stick = directionElement.dataset.stick;
        const direction = directionElement.dataset.direction;
        
        // Check if Ctrl+click for assignment
        if (event.ctrlKey || event.metaKey) {
            this.openAssignmentModal('stick', stickInput);
            return;
        }
        
        // Play mapped sound
        const soundId = this.getMappedSound(stickInput, 'stick');
        if (soundId) {
            this.sendInputEvent('stick_direction', stickInput, soundId, 'stick');
        }
        
        // Visual feedback
        this.setStickDirectionActive(stickInput, true);
        setTimeout(() => this.setStickDirectionActive(stickInput, false), 150);
    }
    
    getMappedSound(input, inputType = 'keyboard') {
        const layout = this.layouts.get(this.currentLayoutId);
        console.log('getMappedSound - layout:', this.currentLayoutId, layout ? 'found' : 'not found');
        if (!layout) {
            console.log('No layout found');
            return null;
        }
        
        // Use the appropriate mapping based on input type
        let mappingGroup;
        if (inputType === 'keyboard') {
            mappingGroup = layout.keyboard_mapping;
        } else if (inputType === 'gamepad') {
            mappingGroup = layout.gamepad_mapping;
        } else if (inputType === 'stick') {
            // Create stick_mapping if it doesn't exist
            if (!layout.stick_mapping) {
                layout.stick_mapping = { base: {} };
            }
            mappingGroup = layout.stick_mapping;
        } else {
            console.log('Unknown input type:', inputType);
            return null;
        }
        
        if (!mappingGroup) {
            console.log('No mapping group found for input type:', inputType);
            return null;
        }
        
        const mapping = mappingGroup.base;
        console.log('Using base mapping for', inputType);
        
        console.log('Mapping for', input, ':', mapping[input], 'from mapping:', mapping);
        return mapping[input] || null;
    }
    
    sendInputEvent(type, input, soundId, inputType = 'keyboard') {
        // Create a unique key for this input+sound combination
        const inputKey = `${inputType}:${input}:${soundId}`;
        const now = Date.now();
        
        // Check if this input+sound is in cooldown
        if (this.inputCooldowns.has(inputKey)) {
            const cooldownEnd = this.inputCooldowns.get(inputKey);
            if (now < cooldownEnd) {
                console.log('Input in cooldown, ignoring:', inputKey, 'cooldown ends in:', cooldownEnd - now, 'ms');
                return;
            } else {
                // Cooldown expired, clean up
                this.inputCooldowns.delete(inputKey);
            }
        }
        
        // Also check if the sound itself is playing or in cooldown
        if (this.playingSounds.has(soundId)) {
            const playingInfo = this.playingSounds.get(soundId);
            if (now < playingInfo.endTime) {
                console.log('Sound still playing, not sending input event:', soundId);
                return;
            }
        }
        
        if (this.soundCooldowns.has(soundId)) {
            const cooldownEnd = this.soundCooldowns.get(soundId);
            if (now < cooldownEnd) {
                console.log('Sound in cooldown, not sending input event:', soundId);
                return;
            }
        }
        
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type,
                input_type: inputType,
                key: input,
                sound_id: soundId,
                timestamp: now
            }));
            
            // Set input cooldown to prevent rapid-fire inputs
            const inputCooldownEnd = now + this.SOUND_BUFFER_MS;
            this.inputCooldowns.set(inputKey, inputCooldownEnd);
            
            // Clean up input cooldown after buffer period
            setTimeout(() => {
                this.inputCooldowns.delete(inputKey);
            }, this.SOUND_BUFFER_MS);
        }
    }
    
    // Simplified combo recording system
    handleComboKeyDown(code) {
        const timestamp = Date.now();
        
        console.log('🎵 Recording combo key:', code, 'pressed keys:', Array.from(this.pressedKeys), 'current step:', Array.from(this.currentStep));
        
        // For virtual keyboard, treat each click as a separate step
        // For real keyboard, group keys pressed within timing window
        const isVirtualClick = !this.pressedKeys.has(code);
        
        if (isVirtualClick) {
            // Virtual keyboard click - create immediate step
            console.log('🖱️ Virtual click, creating immediate step');
            this.createComboStep([code], timestamp);
        } else {
            // Real keyboard - add to current step
            if (this.currentStep.size === 0) {
                this.stepStartTime = timestamp;
                console.log('🆕 Starting new step');
                
                // Check if there are any keys still pressed from previous step that should be included
                const stillPressed = Array.from(this.pressedKeys).filter(key => key !== code);
                if (stillPressed.length > 0) {
                    console.log('🔗 Including previously pressed keys in new step:', stillPressed);
                    stillPressed.forEach(key => this.currentStep.add(key));
                }
                
                // Clear the new keys set for this step
                this.stepNewKeys.clear();
            }
            
            this.currentStep.add(code);
            this.stepNewKeys.add(code); // Track that this key was newly pressed in this step
            console.log('➕ Added to current step:', Array.from(this.currentStep), 'new keys:', Array.from(this.stepNewKeys));
            
            // Instead of using timeout, we'll finalize the step when keys are released
            // But still keep a safety timeout in case keys get stuck
            if (this.comboStepTimeout) {
                clearTimeout(this.comboStepTimeout);
            }
            
            // Much longer safety timeout - step will normally be finalized by keyup events
            this.comboStepTimeout = setTimeout(() => {
                console.log('⏰ Safety timeout, finalizing step after 1000ms');
                this.finalizeCurrentStep();
            }, 1000); // 1 second safety timeout
        }
        
        this.updateComboSequenceDisplay();
        
        // Only set the overall combo timeout if it's not already set
        // This allows for longer combo sequences without resetting the total timeout
        if (!this.comboTimeout) {
            const totalComboTimeout = Math.max(
                parseInt(document.getElementById('combo-timing').value) * 3, // 3x the step timing
                5000 // Minimum 5 seconds for complex combos
            );
            this.comboTimeout = setTimeout(() => {
                console.log('⏰ Total combo recording timeout reached');
                this.stopComboRecording();
            }, totalComboTimeout);
        }
    }
    
    createComboStep(keys, timestamp) {
        const step = {
            keys: [...keys],
            timestamp: timestamp
        };
        this.comboSequence.push(step);
        console.log('Created combo step:', step);
    }
    
    handleComboKeyUp(code) {
        console.log('🔼 Key released during recording:', code, 'current step:', Array.from(this.currentStep), 'new keys:', Array.from(this.stepNewKeys));
        
        // Check if this key was part of the current step
        if (this.currentStep.has(code)) {
            // Only finalize if this was a "new" key in this step, or if no new keys were pressed
            const wasNewKey = this.stepNewKeys.has(code);
            const hasNewKeys = this.stepNewKeys.size > 0;
            
            console.log('🔍 Key release analysis:', {
                code: code,
                wasNewKey: wasNewKey,
                hasNewKeys: hasNewKeys,
                shouldFinalize: wasNewKey || !hasNewKeys
            });
            
            if (wasNewKey) {
                console.log('🏁 New key released, finalizing step');
                
                if (this.comboStepTimeout) {
                    clearTimeout(this.comboStepTimeout);
                    this.comboStepTimeout = null;
                }
                
                this.finalizeCurrentStep();
            } else if (!hasNewKeys) {
                // This is a carried-over key and no new keys were pressed in this step
                // Just remove it from current step without finalizing
                console.log('🗑️ Removing carried-over key without finalizing step');
                this.currentStep.delete(code);
                
                // If current step is now empty, clear it completely
                if (this.currentStep.size === 0) {
                    console.log('🧹 Current step is now empty');
                    if (this.comboStepTimeout) {
                        clearTimeout(this.comboStepTimeout);
                        this.comboStepTimeout = null;
                    }
                }
            } else {
                console.log('⏳ Carried-over key released, but step has new keys, keeping step active');
                this.currentStep.delete(code);
            }
        }
    }
    
    finalizeCurrentStep() {
        if (this.currentStep.size > 0) {
            console.log('✅ Finalizing step with keys:', Array.from(this.currentStep));
            this.createComboStep(Array.from(this.currentStep), this.stepStartTime || Date.now());
            this.currentStep.clear();
            this.stepNewKeys.clear();
            console.log('🧹 Current step and new keys cleared');
        } else {
            console.log('⚠️ Tried to finalize empty step');
        }
    }

    // Gamepad combo recording
    handleComboGamepadDown(buttonId) {
        const timestamp = Date.now();
        
        console.log('🎮 Recording combo gamepad button:', buttonId, 'pressed buttons:', Array.from(this.pressedGamepadButtons || []), 'current step:', Array.from(this.currentStep));
        
        this.pressedGamepadButtons.add(buttonId);
        
        // Add gamepad button with prefix to distinguish from keyboard keys
        const gamepadKey = `gamepad:${buttonId}`;
        
        // For gamepad, group buttons pressed within timing window (similar to keyboard)
        if (this.currentStep.size === 0) {
            this.stepStartTime = timestamp;
            console.log('🆕 Starting new gamepad step');
            this.stepNewKeys.clear();
        }
        
        this.currentStep.add(gamepadKey);
        this.stepNewKeys.add(gamepadKey);
        console.log('🎮 Added gamepad button to current step:', Array.from(this.currentStep), 'new keys:', Array.from(this.stepNewKeys));
        
        // Set safety timeout for gamepad buttons too
        if (this.comboStepTimeout) {
            clearTimeout(this.comboStepTimeout);
        }
        
        this.comboStepTimeout = setTimeout(() => {
            console.log('⏰ Gamepad safety timeout, finalizing step after 1000ms');
            this.finalizeCurrentStep();
        }, 1000);
        
        this.updateComboSequenceDisplay();
        
        // Only set the overall combo timeout if it's not already set
        if (!this.comboTimeout) {
            const totalComboTimeout = Math.max(
                parseInt(document.getElementById('combo-timing').value) * 3, // 3x the step timing
                5000 // Minimum 5 seconds for complex combos
            );
            this.comboTimeout = setTimeout(() => {
                console.log('⏰ Total gamepad combo recording timeout reached');
                this.stopComboRecording();
            }, totalComboTimeout);
        }
    }

    handleComboGamepadUp(buttonId) {
        this.pressedGamepadButtons.delete(buttonId);
        const gamepadKey = `gamepad:${buttonId}`;
        
        console.log('🎮 Gamepad button released during recording:', buttonId, 'current step:', Array.from(this.currentStep), 'new keys:', Array.from(this.stepNewKeys));
        
        // Check if this button was part of the current step
        if (this.currentStep.has(gamepadKey)) {
            // Only finalize if this was a "new" button in this step, or if no new keys were pressed
            const wasNewButton = this.stepNewKeys.has(gamepadKey);
            const hasNewKeys = this.stepNewKeys.size > 0;
            
            console.log('🔍 Gamepad button release analysis:', {
                buttonId: buttonId,
                wasNewButton: wasNewButton,
                hasNewKeys: hasNewKeys,
                stepSize: this.currentStep.size,
                newKeysSize: this.stepNewKeys.size
            });
            
            if (wasNewButton) {
                // This was a new button in this step - finalize the step
                console.log('✅ New gamepad button released, finalizing step');
                this.finalizeCurrentStep();
            } else if (!hasNewKeys) {
                // This is a carried-over button and no new keys were pressed in this step
                // Just remove it from current step without finalizing
                console.log('🗑️ Removing carried-over gamepad button without finalizing step');
                this.currentStep.delete(gamepadKey);
                
                // If current step is now empty, clear it completely
                if (this.currentStep.size === 0) {
                    console.log('🧹 Current step is now empty');
                    if (this.comboStepTimeout) {
                        clearTimeout(this.comboStepTimeout);
                        this.comboStepTimeout = null;
                    }
                }
            }
        }
    }

    // Analog stick combo recording
    handleComboStickDown(direction) {
        const timestamp = Date.now();
        
        console.log('🕹️ Recording combo stick direction:', direction, 'current step:', Array.from(this.currentStep));
        
        // Add stick direction with prefix to distinguish from other inputs
        const stickKey = `stick:${direction}`;
        
        // For analog sticks, group directions pressed within timing window
        if (this.currentStep.size === 0) {
            this.stepStartTime = timestamp;
            console.log('🆕 Starting new stick step');
            this.stepNewKeys.clear();
        }
        
        this.currentStep.add(stickKey);
        this.stepNewKeys.add(stickKey);
        console.log('🕹️ Added stick direction to current step:', Array.from(this.currentStep), 'new keys:', Array.from(this.stepNewKeys));
        
        // Set safety timeout for stick directions too
        if (this.comboStepTimeout) {
            clearTimeout(this.comboStepTimeout);
        }
        
        this.comboStepTimeout = setTimeout(() => {
            console.log('⏰ Stick safety timeout, finalizing step after 1000ms');
            this.finalizeCurrentStep();
        }, 1000);
        
        this.updateComboSequenceDisplay();
        
        // Only set the overall combo timeout if it's not already set
        if (!this.comboTimeout) {
            const totalComboTimeout = Math.max(
                parseInt(document.getElementById('combo-timing').value) * 3, // 3x the step timing
                5000 // Minimum 5 seconds for complex combos
            );
            this.comboTimeout = setTimeout(() => {
                console.log('⏰ Total stick combo recording timeout reached');
                this.stopComboRecording();
            }, totalComboTimeout);
        }
    }

    handleComboStickUp(direction) {
        const stickKey = `stick:${direction}`;
        
        console.log('🕹️ Stick direction released during recording:', direction, 'current step:', Array.from(this.currentStep), 'new keys:', Array.from(this.stepNewKeys));
        
        // Check if this direction was part of the current step
        if (this.currentStep.has(stickKey)) {
            // Only finalize if this was a "new" direction in this step, or if no new keys were pressed
            const wasNewDirection = this.stepNewKeys.has(stickKey);
            const hasNewKeys = this.stepNewKeys.size > 0;
            
            console.log('🔍 Stick direction release analysis:', {
                direction: direction,
                wasNewDirection: wasNewDirection,
                hasNewKeys: hasNewKeys,
                stepSize: this.currentStep.size,
                newKeysSize: this.stepNewKeys.size
            });
            
            if (wasNewDirection) {
                // This was a new direction in this step - finalize the step
                console.log('✅ New stick direction released, finalizing step');
                this.finalizeCurrentStep();
            } else if (!hasNewKeys) {
                // This is a carried-over direction and no new keys were pressed in this step
                // Just remove it from current step without finalizing
                console.log('🗑️ Removing carried-over stick direction without finalizing step');
                this.currentStep.delete(stickKey);
                
                // If current step is now empty, clear it completely
                if (this.currentStep.size === 0) {
                    console.log('🧹 Current step is now empty');
                    if (this.comboStepTimeout) {
                        clearTimeout(this.comboStepTimeout);
                        this.comboStepTimeout = null;
                    }
                }
            }
        }
    }
    
    getCurrentlyPressedInputs() {
        const allInputs = new Set();
        
        // Add keyboard keys
        for (const key of this.pressedKeys) {
            allInputs.add(key);
        }
        
        // Add pressed gamepad buttons
        if (this.pressedGamepadButtons) {
            for (const buttonId of this.pressedGamepadButtons) {
                allInputs.add(`gamepad:${buttonId}`);
            }
        }
        
        // Add active analog stick directions
        if (this.gamepadStickStates) {
            for (const direction of this.gamepadStickStates.leftDirections || []) {
                allInputs.add(`stick:${direction}`);
            }
            for (const direction of this.gamepadStickStates.rightDirections || []) {
                allInputs.add(`stick:${direction}`);
            }
        }
        
        return allInputs;
    }

    checkComboMatch() {
        const layout = this.layouts.get(this.currentLayoutId);
        if (!layout) {
            console.log('No layout found for combo matching');
            return false;
        }
        
        // Get combos for current layout
        const layoutCombos = Array.from(this.combos.values())
            .filter(combo => combo.layout_id === layout.id);
        
        if (layoutCombos.length === 0) {
            console.log('No combos found for current layout:', layout.id);
            return false;
        }
        
        console.log('=== COMBO MATCHING ===');
        console.log('Checking', layoutCombos.length, 'combos for layout:', layout.id);
        
        const currentPressedInputs = this.getCurrentlyPressedInputs();
        const currentPressedKeys = Array.from(currentPressedInputs).sort();
        
        console.log('Currently pressed inputs:', currentPressedKeys);
        console.log('Active combo matches:', this.activeComboMatches.size);
        
        let comboTriggered = false;
        
        // Check each combo
        for (const combo of layoutCombos) {
            if (!combo.sequence || combo.sequence.length === 0) continue;
            
            const comboId = combo.id;
            let matchState = this.activeComboMatches.get(comboId) || {
                currentStepIndex: 0,
                lastMatchTime: 0,
                waitingForKeyRelease: false
            };
            
            // Handle timeout - reset if too much time has passed
            const timeSinceLastMatch = Date.now() - matchState.lastMatchTime;
            const timeoutMs = combo.timing_window_ms || 2000;
            if (matchState.currentStepIndex > 0 && timeSinceLastMatch > timeoutMs) {
                console.log(`Combo ${comboId}: Reset due to timeout`);
                this.activeComboMatches.delete(comboId);
                matchState = { currentStepIndex: 0, lastMatchTime: 0, waitingForKeyRelease: false };
            }
            
            const currentStep = combo.sequence[matchState.currentStepIndex];
            if (!currentStep) continue;
            
            // Normalize expected keys for this step
            let expectedKeys;
             if (currentStep.keys) {
                expectedKeys = currentStep.keys.slice().sort();
            } else if (currentStep.code) {
                expectedKeys = [currentStep.code].sort();
            } else {
                expectedKeys = [currentStep].sort();
            }
            
            console.log(`Combo ${comboId} step ${matchState.currentStepIndex}: expecting [${expectedKeys.join(',')}], got [${currentPressedKeys.join(',')}], waiting: ${matchState.waitingForKeyRelease}`);
            
            // Special debug for Ctrl combinations
            if (expectedKeys.some(key => key.includes('Control')) || currentPressedKeys.some(key => key.includes('Control'))) {
                console.log('🎛️ Ctrl combo debug:', {
                    comboId,
                    step: matchState.currentStepIndex,
                    expected: expectedKeys,
                    current: currentPressedKeys,
                    waiting: matchState.waitingForKeyRelease
                });
            }
            
            // Check if we're waiting for keys to be released before next step
            if (matchState.waitingForKeyRelease) {
                // If no keys are pressed, we can advance to check the next step
                if (currentPressedKeys.length === 0) {
                    console.log(`Combo ${comboId}: Keys released, ready for next step`);
                    matchState.waitingForKeyRelease = false;
                    this.activeComboMatches.set(comboId, matchState);
                }
                continue; // Skip matching while waiting for key release
            }
            
            // Check if current pressed keys exactly match expected keys
            const exactMatch = currentPressedKeys.length === expectedKeys.length &&
                             currentPressedKeys.every((key, index) => key === expectedKeys[index]);
            
            if (exactMatch) {
                console.log(`Combo ${comboId}: Step ${matchState.currentStepIndex} matched exactly!`);
                
                // Advance to next step
                matchState.currentStepIndex++;
                matchState.lastMatchTime = Date.now();
                
                // Check if combo is complete
                if (matchState.currentStepIndex >= combo.sequence.length) {
                    console.log('Combo completed:', comboId, 'triggering sound:', combo.sound_id);
                    this.sendInputEvent('combo_triggered', expectedKeys.join('+'), combo.sound_id);
                    comboTriggered = true;
                    
                    // Reset this combo
                    this.activeComboMatches.delete(comboId);
                } else {
                    // Check if next step requires different keys (sequential pattern)
                    const nextStep = combo.sequence[matchState.currentStepIndex];
                    if (nextStep) {
                        let nextExpectedKeys;
                        if (nextStep.keys) {
                            nextExpectedKeys = nextStep.keys.slice().sort();
                        } else if (nextStep.code) {
                            nextExpectedKeys = [nextStep.code].sort();
                        } else {
                            nextExpectedKeys = [nextStep].sort();
                        }
                        
                        // If next step has different keys, wait for current keys to be released
                        const nextStepHasDifferentKeys = nextExpectedKeys.length !== expectedKeys.length ||
                            !nextExpectedKeys.every((key, index) => key === expectedKeys[index]);
                        
                        if (nextStepHasDifferentKeys) {
                            console.log(`Combo ${comboId}: Next step has different keys, waiting for release`);
                            matchState.waitingForKeyRelease = true;
                        }
                    }
                    
                    // Save match state
                    this.activeComboMatches.set(comboId, matchState);
                }
            } else {
                // No exact match - check if this could be the start of this combo
                if (matchState.currentStepIndex === 0) {
                    const firstStep = combo.sequence[0];
                    let firstStepKeys;
                    if (firstStep.keys) {
                        firstStepKeys = firstStep.keys.slice().sort();
                    } else if (firstStep.code) {
                        firstStepKeys = [firstStep.code].sort();
                    } else {
                        firstStepKeys = [firstStep].sort();
                    }
                    
                    const startsCombo = currentPressedKeys.length === firstStepKeys.length &&
                                      currentPressedKeys.every((key, index) => key === firstStepKeys[index]);
                    
                    if (startsCombo) {
                        console.log(`Combo ${comboId}: Started matching at step 0`);
                        matchState.currentStepIndex = 1;
                        matchState.lastMatchTime = Date.now();
                        
                        // Check if we need to wait for key release before next step
                        if (combo.sequence.length > 1) {
                            const nextStep = combo.sequence[1];
                            let nextExpectedKeys;
                            if (nextStep.keys) {
                                nextExpectedKeys = nextStep.keys.slice().sort();
                            } else if (nextStep.code) {
                                nextExpectedKeys = [nextStep.code].sort();
                            } else {
                                nextExpectedKeys = [nextStep].sort();
                            }
                            
                            const nextStepHasDifferentKeys = nextExpectedKeys.length !== firstStepKeys.length ||
                                !nextExpectedKeys.every((key, index) => key === firstStepKeys[index]);
                            
                            if (nextStepHasDifferentKeys) {
                                matchState.waitingForKeyRelease = true;
                            }
                        }
                        
                        this.activeComboMatches.set(comboId, matchState);
                    }
                } else {
                    // We were in middle of combo but keys don't match - reset
                    console.log(`Combo ${comboId}: Keys don't match, resetting`);
                    this.activeComboMatches.delete(comboId);
                }
            }
        }
        
        return comboTriggered;
    }
    
    startComboRecording() {
        this.isRecordingCombo = true;
        this.comboSequence = [];
        this.currentStep.clear();
        this.stepNewKeys.clear();
        this.stepStartTime = null;
        document.getElementById('combo-sequence').classList.add('recording');
        this.updateComboSequenceDisplay();
    }
    
    stopComboRecording() {
        this.isRecordingCombo = false;
        document.getElementById('combo-sequence').classList.remove('recording');
        
        // Finalize any pending step
        if (this.currentStep.size > 0) {
            this.finalizeCurrentStep();
        }
        
        // Clear timeouts
        if (this.comboTimeout) {
            clearTimeout(this.comboTimeout);
            this.comboTimeout = null;
        }
        if (this.comboStepTimeout) {
            clearTimeout(this.comboStepTimeout);
            this.comboStepTimeout = null;
        }
    }
    
    clearCombo() {
        this.comboSequence = [];
        this.currentStep.clear();
        this.stepNewKeys.clear();
        this.stepStartTime = null;
        this.stopComboRecording();
        this.updateComboSequenceDisplay();
    }
    
    async saveCombo() {
        console.log('saveCombo called, sequence:', this.comboSequence);
        if (this.comboSequence.length === 0) {
            alert('Please record a combo sequence first');
            return;
        }
        
        console.log('Opening assignment modal for combo with sequence:', this.comboSequence);
        // For now, open assignment modal to select sound
        // In a full implementation, you'd have a more sophisticated combo save flow
        this.openAssignmentModal('combo', this.comboSequence);
    }
    
    updateComboSequenceDisplay() {
        const sequenceElement = document.getElementById('combo-sequence');
        
        console.log('Updating combo display:', this.comboSequence, 'current step:', Array.from(this.currentStep));
        
        if (this.comboSequence.length === 0 && this.currentStep.size === 0) {
            if (this.isRecordingCombo) {
                sequenceElement.innerHTML = `<span class="placeholder recording">Recording combo... Press keys!</span>`;
            } else {
                sequenceElement.innerHTML = `<span class="placeholder">Press keys to build combo (like VSCode: Ctrl+K, Ctrl+S)...</span>`;
            }
        } else {
            let displayParts = [];
            
            // Show completed steps
            this.comboSequence.forEach((step, index) => {
                if (step.keys && step.keys.length > 0) {
                    const stepText = step.keys.map(key => this.formatComboKey(key)).join('+');
                    displayParts.push(`<span class="combo-key">${stepText}</span>`);
                    console.log(`Step ${index}: ${stepText}`);
                }
            });
            
            // Show current step being recorded
            if (this.currentStep.size > 0) {
                const currentStepText = Array.from(this.currentStep).map(key => this.formatComboKey(key)).join('+');
                displayParts.push(`<span class="combo-key recording">${currentStepText}</span>`);
                console.log('Current step:', currentStepText);
            }
            
            // Join steps with arrow separator
            if (displayParts.length > 0) {
                sequenceElement.innerHTML = displayParts.join(' <span class="combo-separator">→</span> ');
            }
        }
    }

    formatComboKey(key) {
        // Handle gamepad buttons
        if (key.startsWith('gamepad:')) {
            const buttonId = key.replace('gamepad:', '');
            return this.getGamepadButtonName(buttonId);
        }
        
        // Handle analog stick directions
        if (key.startsWith('stick:')) {
            const direction = key.replace('stick:', '');
            return this.getStickDirectionName(direction);
        }
        
        // Handle keyboard keys
        return key.replace('Key', '').replace('Arrow', '');
    }

    getGamepadButtonName(buttonId) {
        // Map gamepad button IDs to friendly names
        const buttonNames = {
            '0': '×',      // Cross
            '1': '○',      // Circle  
            '2': '□',      // Square
            '3': '△',      // Triangle
            '4': 'L1',     // Left bumper
            '5': 'R1',     // Right bumper
            '6': 'L2',     // Left trigger
            '7': 'R2',     // Right trigger
            '8': 'Share',  // Share button
            '9': 'Options', // Options button
            '10': 'L3',    // Left stick button
            '11': 'R3',    // Right stick button
            '12': '↑',     // D-pad up
            '13': '↓',     // D-pad down
            '14': '←',     // D-pad left
            '15': '→',     // D-pad right
            '16': 'PS',    // PlayStation button
            '17': 'Touchpad' // Touchpad button
        };
        
        return buttonNames[buttonId] || `Btn${buttonId}`;
    }

    getStickDirectionName(direction) {
        // Map stick directions to friendly names
        const directionNames = {
            'left-up': 'L-Stick ↑',
            'left-down': 'L-Stick ↓',
            'left-left': 'L-Stick ←',
            'left-right': 'L-Stick →',
            'right-up': 'R-Stick ↑',
            'right-down': 'R-Stick ↓',
            'right-left': 'R-Stick ←',
            'right-right': 'R-Stick →'
        };
        
        return directionNames[direction] || direction;
    }
    
    // Gamepad support
    startGamepadPolling() {
        const pollGamepads = () => {
            const gamepads = navigator.getGamepads();
            
            // Find DualShock 4 controller
            for (let i = 0; i < gamepads.length; i++) {
                const gamepad = gamepads[i];
                if (gamepad && gamepad.id.toLowerCase().includes('wireless controller')) {
                    this.gamepadIndex = i;
                    this.updateGamepadState(gamepad);
                    break;
                }
            }
            
            requestAnimationFrame(pollGamepads);
        };
        
        requestAnimationFrame(pollGamepads);
    }
    
    updateGamepadState(gamepad) {
        // Check button states
        for (let i = 0; i < gamepad.buttons.length; i++) {
            const button = gamepad.buttons[i];
            const wasPressed = this.gamepadButtonStates[i] || false;
            const isPressed = button.pressed;
            
            if (isPressed && !wasPressed) {
                // Button pressed (initial press)
                console.log(`🎮 Button ${i} (${this.getGamepadButtonName(i.toString())}) pressed`);
                if (i === 6) { // L2 button
                    console.log('🔍 L2 button pressed - checking axes values:', gamepad.axes.map((val, idx) => `axes[${idx}]: ${val.toFixed(3)}`).join(', '));
                }
                this.pressedGamepadButtons.add(i.toString());
                
                if (this.isRecordingCombo) {
                    // Record gamepad button for combo
                    this.handleComboGamepadDown(i.toString());
                } else {
                    // Check for combo match first
                    if (this.checkComboMatch()) {
                        // Combo was triggered, don't play individual sound
                        console.log('Gamepad button triggered combo, skipping individual sound');
                    } else {
                        // Normal gameplay - play assigned sound
                        const soundId = this.getMappedSound(i.toString(), 'gamepad');
                        if (soundId) {
                            this.sendInputEvent('button_press', i.toString(), soundId, 'gamepad');
                        }
                    }
                }
                this.setGamepadButtonActive(i.toString(), true);
            } else if (isPressed && wasPressed) {
                // Button held down - check if we should repeat the sound
                if (!this.isRecordingCombo) {
                    const soundId = this.getMappedSound(i.toString(), 'gamepad');
                    if (soundId && this.shouldRepeatSound(soundId)) {
                        console.log(`🎮 Button ${i} repeat - replaying sound:`, soundId);
                        this.sendInputEvent('button_press', i.toString(), soundId, 'gamepad');
                    }
                }
            } else if (!isPressed && wasPressed) {
                // Button released
                this.pressedGamepadButtons.delete(i.toString());
                
                if (this.isRecordingCombo) {
                    this.handleComboGamepadUp(i.toString());
                } else {
                    // Check combo matches on button release too
                    this.checkComboMatch();
                }
                this.setGamepadButtonActive(i.toString(), false);
            }
            
            this.gamepadButtonStates[i] = isPressed;
        }
        
        // Check analog stick movements
        this.updateAnalogSticks(gamepad);
    }

    updateAnalogSticks(gamepad) {
        // Initialize stick states if not exists
        if (!this.gamepadStickStates) {
            this.gamepadStickStates = {
                leftX: 0, leftY: 0,
                rightX: 0, rightY: 0,
                leftDirections: new Set(),
                rightDirections: new Set()
            };
        }

        const deadzone = 0.3; // Threshold for stick movement
        
        // Debug: Always log axes when L2 is pressed to understand the mapping
        const l2Pressed = gamepad.buttons[6] && gamepad.buttons[6].pressed;
        if (l2Pressed) {
            console.log('🔍 L2 PRESSED - All axes:', gamepad.axes.map((val, i) => `[${i}]:${val.toFixed(3)}`).join(' '));
        }
        
        // Get current stick positions
        // Standard DualShock 4 mapping:
        // axes[0] = Left stick X, axes[1] = Left stick Y  
        // axes[2] = Right stick X, axes[3] = Right stick Y
        // BUT: In some browsers, L2/R2 triggers are ALSO mapped to axes[2]/axes[3]
        // In that case, right stick is moved to axes[4]/axes[5]
        const leftX = gamepad.axes[0] || 0;
        const leftY = gamepad.axes[1] || 0;
        
        let rightX = gamepad.axes[2] || 0;
        let rightY = gamepad.axes[3] || 0;
        
        // SPECIFIC FIX: For 4-axis gamepads where L2 interferes with axes[3]
        // Filter out L2 interference from right stick Y axis
        if (gamepad.axes.length === 4) {
            // Check if L2 is pressed and affecting axes[3]
            const l2Pressed = gamepad.buttons[6] && gamepad.buttons[6].pressed;
            
            if (l2Pressed && Math.abs(gamepad.axes[3]) > 0.05 && Math.abs(gamepad.axes[3]) < 0.2) {
                // L2 is causing interference on axes[3], neutralize it
                rightY = 0;
                console.log('🔧 L2 interference detected on axes[3], neutralizing right stick Y');
            }
        } else if (gamepad.axes.length >= 6) {
            // For 6+ axes gamepads, use axes[4]/axes[5] for right stick
            rightX = gamepad.axes[4] || 0;
            rightY = gamepad.axes[5] || 0;
            if (l2Pressed) {
                console.log('🔧 Using axes[4]/axes[5] for right stick due to 6+ axes gamepad');
            }
        }

        // Process left stick
        this.processStickDirection('left', leftX, leftY, deadzone);
        
        // Process right stick  
        this.processStickDirection('right', rightX, rightY, deadzone);
        
        // Debug right stick movement
        if (Math.abs(rightX) > deadzone || Math.abs(rightY) > deadzone) {
            console.log('🕹️ Right stick movement detected:', {
                rightX: rightX.toFixed(3),
                rightY: rightY.toFixed(3),
                usingAxes: gamepad.axes.length >= 6 ? '[4]/[5]' : '[2]/[3]',
                L2pressed: gamepad.buttons[6] && gamepad.buttons[6].pressed,
                allAxes: gamepad.axes.map((val, i) => `${i}:${val.toFixed(3)}`).join(' ')
            });
        }
        
        // Update stored positions
        this.gamepadStickStates.leftX = leftX;
        this.gamepadStickStates.leftY = leftY;
        this.gamepadStickStates.rightX = rightX;
        this.gamepadStickStates.rightY = rightY;
    }

    processStickDirection(stickName, x, y, deadzone) {
        const previousDirections = new Set(this.gamepadStickStates[`${stickName}Directions`]);
        const currentDirections = new Set();

        // Determine current directions based on stick position
        if (Math.abs(x) > deadzone) {
            if (x > deadzone) {
                currentDirections.add(`${stickName}-right`);
            } else if (x < -deadzone) {
                currentDirections.add(`${stickName}-left`);
            }
        }

        if (Math.abs(y) > deadzone) {
            if (y > deadzone) {
                currentDirections.add(`${stickName}-down`);
            } else if (y < -deadzone) {
                currentDirections.add(`${stickName}-up`);
            }
        }

        // Check for new directions (pressed)
        for (const direction of currentDirections) {
            if (!previousDirections.has(direction)) {
                // Direction started
                
                // DEBUG: Log when right-up is triggered
                if (direction === 'right-up') {
                    console.log('🚨 RIGHT-UP TRIGGERED!', {
                        stickName,
                        x: x.toFixed(3),
                        y: y.toFixed(3),
                        deadzone,
                        yBelowDeadzone: y < -deadzone,
                        direction
                    });
                }
                
                if (this.isRecordingCombo) {
                    this.handleComboStickDown(direction);
                } else {
                    // Check for combo match first
                    if (this.checkComboMatch()) {
                        // Combo was triggered, don't play individual sound
                        console.log('Stick direction triggered combo, skipping individual sound');
                    } else {
                        const soundId = this.getMappedSound(direction, 'stick');
                        if (soundId) {
                            this.sendInputEvent('stick_direction', direction, soundId, 'stick');
                        }
                    }
                }
                this.setStickDirectionActive(direction, true);
            }
        }

        // Check for released directions
        for (const direction of previousDirections) {
            if (!currentDirections.has(direction)) {
                // Direction released
                if (this.isRecordingCombo) {
                    this.handleComboStickUp(direction);
                } else {
                    // Check combo matches on direction release too
                    this.checkComboMatch();
                }
                this.setStickDirectionActive(direction, false);
            }
        }

        // Update stored directions
        this.gamepadStickStates[`${stickName}Directions`] = currentDirections;
    }



    setStickDirectionActive(direction, active) {
        const stickElement = document.querySelector(`[data-stick-input="${direction}"]`);
        if (stickElement) {
            if (active) {
                stickElement.classList.add('active');
            } else {
                stickElement.classList.remove('active');
            }
        }
    }
    
    // File upload
    async handleSoundUpload(files) {
        for (const file of files) {
            if (!file.type.startsWith('audio/')) continue;
            
            const formData = new FormData();
            formData.append('audio', file);
            formData.append('uploaded_by', 'user');
            
            try {
                const response = await fetch('/api/sounds/upload', {
                    method: 'POST',
                    body: formData
                });
                
                if (response.ok) {
                    console.log(`Uploaded: ${file.name}`);
                } else {
                    console.error(`Failed to upload ${file.name}`);
                }
            } catch (err) {
                console.error(`Error uploading ${file.name}:`, err);
            }
        }
    }
    
    // UI Updates
    updateConnectionStatus(status) {
        const statusElement = document.getElementById('connection-status');
        statusElement.className = `connection-status ${status}`;
        
        switch (status) {
            case 'connected':
                statusElement.textContent = '🟢 Connected';
                break;
            case 'disconnected':
                statusElement.textContent = '🔴 Disconnected';
                break;
            case 'connecting':
                statusElement.textContent = '🟡 Connecting...';
                break;
        }
    }
    
    updateLoadingProgress() {
        const { loaded, total } = this.loadingProgress;
        const percentage = total > 0 ? (loaded / total) * 100 : 100;
        
        document.getElementById('progress-fill').style.width = `${percentage}%`;
        
        if (total === 0) {
            document.getElementById('progress-text').textContent = 'No sounds to load';
            // Hide immediately if no sounds
            setTimeout(() => {
                document.getElementById('loading-progress').style.display = 'none';
            }, 500);
        } else {
            document.getElementById('progress-text').textContent = 
                `Loaded ${loaded}/${total} sounds`;
            
            if (loaded === total) {
                setTimeout(() => {
                    document.getElementById('loading-progress').style.display = 'none';
                }, 1000);
            }
        }
    }
    
    updateLayoutUI() {
        const layoutSelect = document.getElementById('layout-select');
        
        // Clear existing options
        layoutSelect.innerHTML = '';
        
        // Add all layout options (no filtering needed)
        const allLayouts = Array.from(this.layouts.values());
        
        if (allLayouts.length === 0) {
            const option = document.createElement('option');
            option.value = '';
            option.textContent = 'No layouts available';
            layoutSelect.appendChild(option);
            return;
        }
        
        allLayouts.forEach(layout => {
            const option = document.createElement('option');
            option.value = layout.id;
            option.textContent = layout.name;
            option.selected = layout.id === this.currentLayoutId;
            layoutSelect.appendChild(option);
        });
        
        this.updateVirtualInterface();
    }
    
    
    updateVirtualInterface() {
        const layout = this.layouts.get(this.currentLayoutId);
        if (!layout) return;
        
        // Update both keyboard and gamepad interfaces
        this.updateKeyboardInterface(layout);
        this.updateGamepadInterface(layout);
        this.updateStickInterface(layout);
    }
    
    updateKeyboardInterface(layout) {
        const keys = document.querySelectorAll('.key');
        
        keys.forEach(key => {
            const code = key.dataset.code;
            const soundId = this.getMappedSound(code);
            
            // Update visual state
            key.classList.toggle('has-sound', !!soundId);
            key.classList.toggle('loading', soundId && !this.sounds.has(soundId));
            
            // Set up global tooltip for keys with sounds
            if (soundId && this.sounds.has(soundId)) {
                const metadata = this.soundsMetadata.get(soundId);
                const displayName = metadata ? (metadata.name || metadata.filename.replace(/\.[^/.]+$/, "")) : 'Sound';
                const tooltipText = displayName.length > 20 ? displayName.substring(0, 20) + '...' : displayName;
                
                // Store tooltip text as data attribute
                key.dataset.tooltip = tooltipText;
                
                // Add tooltip event listeners if not already added
                if (!key.hasAttribute('data-tooltip-enabled')) {
                    key.addEventListener('mouseenter', (e) => this.showGlobalTooltip(e, key.dataset.tooltip));
                    key.addEventListener('mouseleave', () => this.hideGlobalTooltip());
                    key.setAttribute('data-tooltip-enabled', 'true');
                }
            } else {
                // Remove tooltip data for keys without sounds
                delete key.dataset.tooltip;
                key.removeAttribute('data-tooltip-enabled');
            }
        });
    }
    
    updateGamepadInterface(layout) {
        const buttons = document.querySelectorAll('.gamepad-button, .dpad-button');
        
        buttons.forEach(button => {
            const buttonIndex = button.dataset.button;
            const soundId = this.getMappedSound(buttonIndex, 'gamepad');
            
            // Update visual state
            button.classList.toggle('has-sound', !!soundId);
            button.classList.toggle('loading', soundId && !this.sounds.has(soundId));
            
            // Set up global tooltip for buttons with sounds
            if (soundId && this.sounds.has(soundId)) {
                const metadata = this.soundsMetadata.get(soundId);
                const displayName = metadata ? metadata.filename.replace(/\.[^/.]+$/, "") : 'Sound';
                const tooltipText = displayName.length > 20 ? displayName.substring(0, 20) + '...' : displayName;
                
                // Store tooltip text as data attribute
                button.dataset.tooltip = tooltipText;
                
                // Add tooltip event listeners if not already added
                if (!button.hasAttribute('data-tooltip-enabled')) {
                    button.addEventListener('mouseenter', (e) => this.showGlobalTooltip(e, button.dataset.tooltip));
                    button.addEventListener('mouseleave', () => this.hideGlobalTooltip());
                    button.setAttribute('data-tooltip-enabled', 'true');
                }
            } else {
                // Remove tooltip data for buttons without sounds
                delete button.dataset.tooltip;
                button.removeAttribute('data-tooltip-enabled');
            }
        });
    }
    
    updateStickInterface(layout) {
        const stickDirections = document.querySelectorAll('.stick-direction');
        
        stickDirections.forEach(direction => {
            const stickInput = direction.dataset.stickInput;
            const soundId = this.getMappedSound(stickInput, 'stick');
            
            // Update visual state
            direction.classList.toggle('has-sound', !!soundId);
            
            // Set up global tooltip for directions with sounds
            if (soundId && this.sounds.has(soundId)) {
                const metadata = this.soundsMetadata.get(soundId);
                const displayName = metadata ? metadata.filename.replace(/\.[^/.]+$/, "") : 'Sound';
                const tooltipText = displayName.length > 20 ? displayName.substring(0, 20) + '...' : displayName;
                
                // Store tooltip text as data attribute
                direction.dataset.tooltip = tooltipText;
                
                // Add tooltip event listeners if not already added
                if (!direction.hasAttribute('data-tooltip-enabled')) {
                    direction.addEventListener('mouseenter', (e) => this.showGlobalTooltip(e, direction.dataset.tooltip));
                    direction.addEventListener('mouseleave', () => this.hideGlobalTooltip());
                    direction.setAttribute('data-tooltip-enabled', 'true');
                }
            } else {
                // Remove tooltip data for directions without sounds
                delete direction.dataset.tooltip;
                direction.removeAttribute('data-tooltip-enabled');
            }
        });
    }
    
    updateSoundLibrary() {
        const soundList = document.getElementById('sound-list');
        
        // Remove existing event listeners by cloning the element
        const newSoundList = soundList.cloneNode(false);
        soundList.parentNode.replaceChild(newSoundList, soundList);
        
        newSoundList.innerHTML = '';
        
        if (this.sounds.size === 0) {
            newSoundList.innerHTML = `
                <div style="text-align: center; color: #666; padding: 20px; font-style: italic;">
                    No sounds uploaded yet.<br>
                    Click "Upload Sounds" to add audio files.
                </div>
            `;
            return;
        }
        
        this.sounds.forEach((audioBuffer, soundId) => {
            const metadata = this.soundsMetadata.get(soundId);
            const soundItem = document.createElement('div');
            soundItem.className = 'sound-item';
            soundItem.draggable = true;
            soundItem.dataset.soundId = soundId;
            
            const displayName = metadata ? (metadata.name || metadata.filename) : `Sound ${soundId.substring(0, 8)}`;
            soundItem.innerHTML = `
                <div class="sound-info">
                    <span class="sound-name">${displayName}</span>
                    <span class="sound-duration">${audioBuffer.duration.toFixed(1)}s</span>
                </div>
                <div class="sound-actions">
                    <div class="sound-play-icon">▶</div>
                    <button class="sound-edit" data-sound-id="${soundId}" title="Edit sound name">✏️</button>
                    <button class="sound-delete" data-sound-id="${soundId}" title="Delete sound">×</button>
                </div>
            `;
            
            newSoundList.appendChild(soundItem);
        });
        
        // Add click event listener to play sounds and handle edit/delete
        newSoundList.addEventListener('click', (e) => {
            if (e.target.classList.contains('sound-delete')) {
                e.stopPropagation();
                const soundId = e.target.dataset.soundId;
                this.deleteSound(soundId);
            } else if (e.target.classList.contains('sound-edit')) {
                e.stopPropagation();
                const soundId = e.target.dataset.soundId;
                this.editSound(soundId);
            } else {
                const soundItem = e.target.closest('.sound-item');
                if (soundItem) {
                    const soundId = soundItem.dataset.soundId;
                    console.log('🎵 Playing sound from library:', soundId);
                    console.log('🎵 Sound exists in sounds map:', this.sounds.has(soundId));
                    console.log('🎵 Sound metadata:', this.soundsMetadata.get(soundId));
                    this.playSound(soundId);
                    
                    // Add visual feedback
                    soundItem.classList.add('playing');
                    setTimeout(() => {
                        soundItem.classList.remove('playing');
                    }, 300);
                }
            }
        });
    }
    
    updateComboList() {
        const comboList = document.getElementById('combo-list');
        
        // Remove existing event listeners by cloning the element
        const newComboList = comboList.cloneNode(false);
        comboList.parentNode.replaceChild(newComboList, comboList);
        
        newComboList.innerHTML = '';
        
        const layout = this.layouts.get(this.currentLayoutId);
        if (!layout) return;
        
        const layoutCombos = Array.from(this.combos.values())
            .filter(combo => combo.layout_id === layout.id);
        
        layoutCombos.forEach(combo => {
            const comboItem = document.createElement('div');
            comboItem.className = 'combo-item';
            
            let sequenceDisplay = '';
            
            if (combo.sequence && combo.sequence.length > 0) {
                // Handle new step-based format
                if (combo.sequence[0].keys) {
                    sequenceDisplay = combo.sequence.map(step => {
                        const stepText = step.keys.map(key => this.formatComboKey(key)).join('+');
                        return `<span class="combo-key">${stepText}</span>`;
                    }).join(' <span class="combo-separator">→</span> ');
                } else {
                    // Handle old format for backward compatibility
                    const comboType = combo.combo_type || 'sequential';
                    const separator = comboType === 'simultaneous' ? ' + ' : ' → ';
                    sequenceDisplay = combo.sequence.map(item => {
                        const keyText = item.code || item;
                        if (item.modifiers && item.modifiers.length > 0) {
                            const modText = item.modifiers.map(mod => mod.replace('Left', '').replace('Right', '')).join('+');
                            return `<span class="combo-key">${modText}+${keyText}</span>`;
                        }
                        return `<span class="combo-key">${keyText}</span>`;
                    }).join(separator);
                }
            }
            
            comboItem.innerHTML = `
                <div class="combo-info">
                    <div class="combo-sequence-display">
                        ${sequenceDisplay}
                    </div>
                    <div class="combo-type-label">Mixed Pattern</div>
                </div>
                <div class="combo-actions">
                    <button class="edit-combo" data-combo-id="${combo.id}">Edit</button>
                    <button class="delete-combo" data-combo-id="${combo.id}">Delete</button>
                </div>
            `;
            
            newComboList.appendChild(comboItem);
        });
        
        // Add edit and delete event listeners
        newComboList.addEventListener('click', (e) => {
            if (e.target.classList.contains('delete-combo')) {
                this.deleteCombo(e.target.dataset.comboId);
            } else if (e.target.classList.contains('edit-combo')) {
                this.editCombo(e.target.dataset.comboId);
            }
        });
    }
    
    // Visual feedback
    setKeyActive(code, active) {
        const key = document.querySelector(`[data-code="${code}"]`);
        if (key) {
            key.classList.toggle('active', active);
        }
    }
    
    setGamepadButtonActive(button, active) {
        const buttonElement = document.querySelector(`[data-button="${button}"]`);
        if (buttonElement) {
            buttonElement.classList.toggle('active', active);
        }
    }
    
    setStickDirectionActive(stickInput, active) {
        const directionElement = document.querySelector(`[data-stick-input="${stickInput}"]`);
        if (directionElement) {
            directionElement.classList.toggle('active', active);
        }
    }
    
    visualFeedback(inputType, input) {
        if (inputType === 'keyboard') {
            this.setKeyActive(input, true);
            setTimeout(() => this.setKeyActive(input, false), 150);
        } else if (inputType === 'gamepad') {
            this.setGamepadButtonActive(input, true);
            setTimeout(() => this.setGamepadButtonActive(input, false), 150);
        }
    }
    
    // Layout management
    async switchLayout(layoutId) {
        try {
            const response = await fetch('/api/app-state', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ current_layout_id: layoutId })
            });
            
            if (response.ok) {
                this.currentLayoutId = layoutId;
                this.updateVirtualInterface();
            }
        } catch (err) {
            console.error('Failed to switch layout:', err);
        }
    }
    
    
    // Layout Management UI
    openLayoutModal(editingLayout = null) {
        const modal = document.getElementById('layout-modal');
        const title = document.getElementById('layout-modal-title');
        const form = document.getElementById('layout-form');
        const saveButton = document.getElementById('save-layout');
        const backButton = document.getElementById('close-layout-modal');
        
        // Update back button text based on whether we'll return to management modal
        if (this.shouldReopenManagementModal) {
            backButton.textContent = '← Back';
            backButton.className = 'back-button';
        } else {
            backButton.textContent = '×';
            backButton.className = 'close-button';
        }
        
        if (editingLayout) {
            title.textContent = 'Edit Layout';
            saveButton.textContent = 'Save Changes';
            document.getElementById('layout-name').value = editingLayout.name;
            form.dataset.editingId = editingLayout.id;
        } else {
            title.textContent = 'Create New Layout';
            saveButton.textContent = 'Create Layout';
            form.reset();
            delete form.dataset.editingId;
        }
        
        // Populate base layout options
        this.populateBaseLayoutOptions();
        
        modal.classList.add('active');
    }
    
    closeLayoutModal() {
        const modal = document.getElementById('layout-modal');
        const form = document.getElementById('layout-form');
        modal.classList.remove('active');
        form.reset();
        delete form.dataset.editingId;
        
        // If we came from the management modal, reopen it
        if (this.shouldReopenManagementModal) {
            this.shouldReopenManagementModal = false;
            this.openLayoutManagementModal();
        }
    }
    
    openLayoutManagementModal() {
        const modal = document.getElementById('layout-management-modal');
        modal.classList.add('active');
        this.updateLayoutManagementUI();
    }
    
    closeLayoutManagementModal() {
        const modal = document.getElementById('layout-management-modal');
        modal.classList.remove('active');
    }
    
    populateBaseLayoutOptions() {
        const baseLayoutSelect = document.getElementById('base-layout');
        
        baseLayoutSelect.innerHTML = '<option value="">Start Empty</option>';
        
        Array.from(this.layouts.values()).forEach(layout => {
            const option = document.createElement('option');
            option.value = layout.id;
            option.textContent = layout.name;
            baseLayoutSelect.appendChild(option);
        });
    }
    
    async saveNewLayout() {
        const form = document.getElementById('layout-form');
        const formData = new FormData(form);
        const editingId = form.dataset.editingId;
        
        const layoutData = {
            name: formData.get('name')
        };
        
        // If editing existing layout
        if (editingId) {
            layoutData.id = editingId;
            const existingLayout = this.layouts.get(editingId);
            if (existingLayout) {
                layoutData.keyboard_mapping = existingLayout.keyboard_mapping;
                layoutData.gamepad_mapping = existingLayout.gamepad_mapping;
            }
        } else {
            // Creating new layout - copy from base if selected
            const baseLayoutId = formData.get('base_layout');
            if (baseLayoutId) {
                const baseLayout = this.layouts.get(baseLayoutId);
                if (baseLayout) {
                    layoutData.keyboard_mapping = JSON.parse(JSON.stringify(baseLayout.keyboard_mapping || {
                        base: {}, ctrl: {}, shift: {}, ctrl_shift: {}
                    }));
                    layoutData.gamepad_mapping = JSON.parse(JSON.stringify(baseLayout.gamepad_mapping || {
                        base: {}, ctrl: {}, shift: {}, ctrl_shift: {}
                    }));
                }
            } else {
                layoutData.keyboard_mapping = {
                    base: {}, ctrl: {}, shift: {}, ctrl_shift: {}
                };
                layoutData.gamepad_mapping = {
                    base: {}, ctrl: {}, shift: {}, ctrl_shift: {}
                };
            }
        }
        
        try {
            const response = await fetch('/api/layouts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(layoutData)
            });
            
            if (response.ok) {
                const layout = await response.json();
                this.layouts.set(layout.id, layout);
                this.updateLayoutUI();
                this.updateLayoutManagementUI();
                
                // Switch to the new/edited layout
                this.switchLayout(layout.id);
                
                this.closeLayoutModal();
                console.log(editingId ? 'Layout updated' : 'Layout created');
            } else {
                console.error('Failed to save layout');
            }
        } catch (err) {
            console.error('Error saving layout:', err);
        }
    }
    
    async duplicateCurrentLayout() {
        const currentLayout = this.layouts.get(this.currentLayoutId);
        if (!currentLayout) {
            alert('No layout selected to duplicate');
            return;
        }
        
        const duplicatedLayout = {
            name: `${currentLayout.name} (Copy)`,
            keyboard_mapping: JSON.parse(JSON.stringify(currentLayout.keyboard_mapping || {
                base: {}, ctrl: {}, shift: {}, ctrl_shift: {}
            })),
            gamepad_mapping: JSON.parse(JSON.stringify(currentLayout.gamepad_mapping || {
                base: {}, ctrl: {}, shift: {}, ctrl_shift: {}
            }))
        };
        
        try {
            const response = await fetch('/api/layouts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(duplicatedLayout)
            });
            
            if (response.ok) {
                const layout = await response.json();
                this.layouts.set(layout.id, layout);
                this.updateLayoutUI();
                this.updateLayoutManagementUI();
                this.switchLayout(layout.id);
                console.log('Layout duplicated');
            } else {
                console.error('Failed to duplicate layout');
            }
        } catch (err) {
            console.error('Error duplicating layout:', err);
        }
    }
    
    async deleteLayout(layoutId) {
        console.log('deleteLayout called for:', layoutId);
        
        if (layoutId === this.currentLayoutId) {
            alert('Cannot delete the currently active layout');
            return;
        }
        
        const layout = this.layouts.get(layoutId);
        if (!layout) return;
        
        if (!confirm(`Are you sure you want to delete the layout "${layout.name}"?`)) {
            return;
        }
        
        try {
            const response = await fetch(`/api/layouts/${layoutId}`, {
                method: 'DELETE'
            });
            
            if (response.ok) {
                this.layouts.delete(layoutId);
                this.updateLayoutUI();
                this.updateLayoutManagementUI();
                console.log('Layout deleted successfully');
            } else {
                console.error('Failed to delete layout, status:', response.status);
                const errorText = await response.text();
                console.error('Error response:', errorText);
                alert(`Failed to delete layout: ${response.status} ${errorText}`);
            }
        } catch (err) {
            console.error('Error deleting layout:', err);
        }
    }
    
    updateLayoutManagementUI() {
        const layoutList = document.getElementById('layout-list');
        const duplicateBtn = document.getElementById('duplicate-layout-btn');
        
        // Enable/disable duplicate button
        duplicateBtn.disabled = !this.currentLayoutId;
        
        // Remove existing event listeners by cloning the element
        const newLayoutList = layoutList.cloneNode(false);
        layoutList.parentNode.replaceChild(newLayoutList, layoutList);
        
        newLayoutList.innerHTML = '';
        
        if (this.layouts.size === 0) {
            newLayoutList.innerHTML = `
                <div style="text-align: center; color: #666; padding: 20px; font-style: italic;">
                    No layouts available.<br>
                    Click "New Layout" to create one.
                </div>
            `;
            return;
        }
        
        Array.from(this.layouts.values())
            .sort((a, b) => a.name.localeCompare(b.name))
            .forEach(layout => {
                const layoutItem = document.createElement('div');
                layoutItem.className = `layout-item ${layout.id === this.currentLayoutId ? 'current' : ''}`;
                
                const keyboardMappings = Object.keys(layout.keyboard_mapping?.base || {}).length;
                const gamepadMappings = Object.keys(layout.gamepad_mapping?.base || {}).length;
                const mappingCount = keyboardMappings + gamepadMappings;
                
                layoutItem.innerHTML = `
                    <div class="layout-info">
                        <div class="layout-name">${layout.name}</div>
                        <div class="layout-meta">${mappingCount} mappings</div>
                    </div>
                    <div class="layout-actions-buttons">
                        <button class="layout-action-btn edit-layout" data-layout-id="${layout.id}">Edit</button>
                        <button class="layout-action-btn delete-layout" data-layout-id="${layout.id}">Delete</button>
                    </div>
                `;
                
                newLayoutList.appendChild(layoutItem);
            });
        
        // Add event listeners for edit/delete buttons
        newLayoutList.addEventListener('click', (e) => {
            const layoutId = e.target.dataset.layoutId;
            if (!layoutId) return;
            
            if (e.target.classList.contains('edit-layout')) {
                const layout = this.layouts.get(layoutId);
                // Close the management modal before opening the edit modal
                this.closeLayoutManagementModal();
                // Set flag to reopen management modal after editing
                this.shouldReopenManagementModal = true;
                this.openLayoutModal(layout);
            } else if (e.target.classList.contains('delete-layout')) {
                this.deleteLayout(layoutId);
            }
        });
    }
    
    // Assignment modal
    openAssignmentModal(type, target) {
        const modal = document.getElementById('assignment-modal');
        const targetElement = document.getElementById('assignment-target');
        
        let targetText;
        if (type === 'keyboard') {
            targetText = `Keyboard Key: ${target}`;
        } else if (type === 'gamepad') {
            targetText = `Gamepad Button: ${target}`;
        } else if (type === 'stick') {
            const [stick, direction] = target.split('-');
            targetText = `${stick.charAt(0).toUpperCase() + stick.slice(1)} Stick: ${direction.toUpperCase()}`;
        } else if (type === 'combo') {
            // Handle new step-based combo format
            if (target && target.length > 0) {
                const comboSteps = target.map(step => {
                    if (step.keys && step.keys.length > 0) {
                        return step.keys.join('+');
                    } else if (step.code) {
                        // Backward compatibility
                        return step.code;
                    } else {
                        return step.toString();
                    }
                });
                targetText = `Combo: ${comboSteps.join(' → ')}`;
            } else {
                targetText = `Combo: (empty)`;
            }
        }
        
        targetElement.textContent = targetText;
        
        // Show/hide clear button based on whether there's a current mapping
        const clearButton = document.getElementById('clear-mapping-btn');
        let hasMapping = false;
        
        if (type === 'keyboard' || type === 'gamepad' || type === 'stick') {
            const layout = this.layouts.get(this.currentLayoutId);
            if (layout) {
                if (type === 'keyboard') {
                    hasMapping = layout.keyboard_mapping && layout.keyboard_mapping.base && layout.keyboard_mapping.base[target];
                } else if (type === 'gamepad') {
                    hasMapping = layout.gamepad_mapping && layout.gamepad_mapping.base && layout.gamepad_mapping.base[target];
                } else if (type === 'stick') {
                    hasMapping = layout.stick_mapping && layout.stick_mapping.base && layout.stick_mapping.base[target];
                }
            }
        } else if (type === 'combo') {
            // Check if there's a combo with this sequence
            for (const [comboId, combo] of this.combos) {
                if (combo.layout_id === this.currentLayoutId && 
                    JSON.stringify(combo.sequence) === JSON.stringify(target)) {
                    hasMapping = true;
                    break;
                }
            }
        }
        
        // Always show the button, but enable/disable it based on mapping
        clearButton.style.display = 'block';
        clearButton.disabled = !hasMapping;
        
        modal.classList.add('active');
        
        // Populate sound list
        this.populateModalSoundList();
        
        // Clear search input and focus on it
        const modalSearchInput = document.getElementById('modal-sound-search');
        if (modalSearchInput) {
            modalSearchInput.value = '';
            // Focus on search bar after modal is fully displayed
            setTimeout(() => {
                modalSearchInput.focus();
            }, 100);
        }
        
        // Store assignment target
        this.assignmentTarget = { type, target };
    }
    
    closeAssignmentModal() {
        document.getElementById('assignment-modal').classList.remove('active');
        this.assignmentTarget = null;
    }
    
    handleEscapeKey() {
        // Check which modal is currently open and close it
        const assignmentModal = document.getElementById('assignment-modal');
        const layoutModal = document.getElementById('layout-modal');
        const layoutManagementModal = document.getElementById('layout-management-modal');
        const recordingModal = document.getElementById('recording-modal');
        
        if (assignmentModal.classList.contains('active')) {
            this.closeAssignmentModal();
        } else if (layoutModal.classList.contains('active')) {
            this.closeLayoutModal();
        } else if (layoutManagementModal.classList.contains('active')) {
            this.closeLayoutManagementModal();
        } else if (recordingModal.classList.contains('active')) {
            this.closeRecordingModal();
        }
    }
    
    populateModalSoundList() {
        const soundGrid = document.getElementById('modal-sound-list');
        soundGrid.innerHTML = '';
        
        this.sounds.forEach((audioBuffer, soundId) => {
            const metadata = this.soundsMetadata.get(soundId);
            const soundItem = document.createElement('div');
            soundItem.className = 'modal-sound-item';
            soundItem.dataset.soundId = soundId;
            
            const displayName = metadata ? metadata.filename : `Sound ${soundId.substring(0, 8)}`;
            soundItem.innerHTML = `
                <div class="sound-info">
                    <div class="sound-name">${displayName}</div>
                    <div class="sound-duration">${audioBuffer.duration.toFixed(1)}s</div>
                </div>
                <button class="play-sound-btn" title="Play sound">▶</button>
            `;
            
            // Add click handler for assignment (clicking on the sound info area)
            const soundInfo = soundItem.querySelector('.sound-info');
            soundInfo.addEventListener('click', () => {
                this.assignSound(soundId);
            });
            
            // Add click handler for play button
            const playButton = soundItem.querySelector('.play-sound-btn');
            playButton.addEventListener('click', (e) => {
                e.stopPropagation(); // Prevent assignment when clicking play
                this.playSound(soundId);
            });
            
            soundGrid.appendChild(soundItem);
        });
    }
    
    async assignSound(soundId) {
        if (!this.assignmentTarget) {
            console.error('No assignment target set');
            return;
        }
        
        const { type, target } = this.assignmentTarget;
        const layout = this.layouts.get(this.currentLayoutId);
        if (!layout) {
            console.error('No current layout found:', this.currentLayoutId);
            return;
        }
        
        console.log('Assigning sound:', soundId, 'to', type, target, 'in layout:', layout.id);
        
        // Update layout mapping based on input type
        if (type === 'keyboard') {
            if (!layout.keyboard_mapping) {
                layout.keyboard_mapping = { base: {}, ctrl: {}, shift: {}, ctrl_shift: {} };
            }
            layout.keyboard_mapping.base[target] = soundId;
        } else if (type === 'gamepad') {
            if (!layout.gamepad_mapping) {
                layout.gamepad_mapping = { base: {}, ctrl: {}, shift: {}, ctrl_shift: {} };
            }
            layout.gamepad_mapping.base[target] = soundId;
        } else if (type === 'stick') {
            if (!layout.stick_mapping) {
                layout.stick_mapping = { base: {} };
            }
            layout.stick_mapping.base[target] = soundId;
        }
        
        // Save layout
        try {
            console.log('Sending layout update to server:', layout);
            const response = await fetch('/api/layouts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(layout)
            });
            
            if (response.ok) {
                const updatedLayout = await response.json();
                console.log('Layout updated successfully:', updatedLayout);
                this.layouts.set(updatedLayout.id, updatedLayout);
                this.updateVirtualInterface();
            } else {
                console.error('Failed to update layout, status:', response.status);
                const errorText = await response.text();
                console.error('Error response:', errorText);
            }
        } catch (err) {
            console.error('Failed to update layout:', err);
        }
        
        if (type === 'combo') {
            // Save combo
            try {
                const timingMs = parseInt(document.getElementById('combo-timing').value) || 1000;
                const comboData = {
                    layout_id: layout.id,
                    sequence: target, // target is the combo sequence array (now step-based)
                    timing_window_ms: timingMs,
                    sound_id: soundId,
                    combo_type: 'mixed' // New mixed pattern type
                };
                
                console.log('Sending combo creation to server:', comboData);
                const response = await fetch('/api/combos', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(comboData)
                });
                
                if (response.ok) {
                    const newCombo = await response.json();
                    console.log('Combo created successfully:', newCombo);
                    this.combos.set(newCombo.id, newCombo);
                    this.updateComboList();
                    
                    // Clear the combo builder
                    this.clearCombo();
                } else {
                    console.error('Failed to create combo, status:', response.status);
                    const errorText = await response.text();
                    console.error('Error response:', errorText);
                    alert(`Failed to create combo: ${response.status} ${errorText}`);
                }
            } catch (err) {
                console.error('Failed to create combo:', err);
                alert(`Error creating combo: ${err.message}`);
            }
        }
        
        this.closeAssignmentModal();
    }
    
    async clearKeyMapping() {
        if (!this.assignmentTarget) {
            console.error('No assignment target set');
            return;
        }
        
        const { type, target } = this.assignmentTarget;
        const layout = this.layouts.get(this.currentLayoutId);
        if (!layout) {
            console.error('No current layout found:', this.currentLayoutId);
            return;
        }
        
        console.log('Clearing mapping for:', type, target, 'in layout:', layout.id);
        
        if (type === 'keyboard' || type === 'gamepad' || type === 'stick') {
            // Remove the key from the mapping
            let mapping;
            if (type === 'keyboard') {
                mapping = layout.keyboard_mapping && layout.keyboard_mapping.base;
            } else if (type === 'gamepad') {
                mapping = layout.gamepad_mapping && layout.gamepad_mapping.base;
            } else if (type === 'stick') {
                mapping = layout.stick_mapping && layout.stick_mapping.base;
            }
            
            if (mapping && mapping[target]) {
                delete mapping[target];
                
                // Save layout
                try {
                    console.log('Sending layout update to server after clearing:', layout);
                    const response = await fetch('/api/layouts', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(layout)
                    });
                    
                    if (response.ok) {
                        const updatedLayout = await response.json();
                        console.log('Layout updated successfully after clearing:', updatedLayout);
                        this.updateVirtualInterface();
                    } else {
                        console.error('Failed to update layout after clearing, status:', response.status);
                        const errorText = await response.text();
                        console.error('Error response:', errorText);
                    }
                } catch (err) {
                    console.error('Failed to update layout after clearing:', err);
                }
            } else {
                console.log('No mapping found for:', target);
            }
        } else if (type === 'combo') {
            // For combos, we need to delete the combo entirely
            // Find and delete the combo that matches the target sequence
            const combosToDelete = [];
            this.combos.forEach((combo, comboId) => {
                if (combo.layout_id === this.currentLayoutId && 
                    JSON.stringify(combo.sequence) === JSON.stringify(target)) {
                    combosToDelete.push(comboId);
                }
            });
            
            for (const comboId of combosToDelete) {
                try {
                    const response = await fetch(`/api/combos/${comboId}`, {
                        method: 'DELETE'
                    });
                    
                    if (response.ok) {
                        console.log('Combo deleted successfully:', comboId);
                        this.combos.delete(comboId);
                        this.updateComboList();
                    } else {
                        console.error('Failed to delete combo, status:', response.status);
                    }
                } catch (err) {
                    console.error('Failed to delete combo:', err);
                }
            }
        }
        
        this.closeAssignmentModal();
    }
    
    // Drag and drop
    setupDragAndDrop() {
        // Make sound items draggable
        document.addEventListener('dragstart', (e) => {
            if (e.target.classList.contains('sound-item')) {
                e.dataTransfer.setData('text/plain', e.target.dataset.soundId);
                e.target.classList.add('dragging');
            }
        });
        
        document.addEventListener('dragend', (e) => {
            if (e.target.classList.contains('sound-item')) {
                e.target.classList.remove('dragging');
            }
        });
        
        // Make keys/buttons drop targets
        document.addEventListener('dragover', (e) => {
            if (e.target.classList.contains('key') || 
                e.target.classList.contains('gamepad-button') ||
                e.target.classList.contains('dpad-button') ||
                e.target.classList.contains('stick-direction')) {
                e.preventDefault();
            }
        });
        
        document.addEventListener('drop', (e) => {
            if (e.target.classList.contains('key')) {
                e.preventDefault();
                const soundId = e.dataTransfer.getData('text/plain');
                const code = e.target.dataset.code;
                this.assignmentTarget = { type: 'keyboard', target: code };
                this.assignSound(soundId);
            } else if (e.target.classList.contains('gamepad-button') || 
                       e.target.classList.contains('dpad-button')) {
                e.preventDefault();
                const soundId = e.dataTransfer.getData('text/plain');
                const button = e.target.dataset.button;
                this.assignmentTarget = { type: 'gamepad', target: button };
                this.assignSound(soundId);
            } else if (e.target.classList.contains('stick-direction')) {
                e.preventDefault();
                const soundId = e.dataTransfer.getData('text/plain');
                const stickInput = e.target.dataset.stickInput;
                this.assignmentTarget = { type: 'stick', target: stickInput };
                this.assignSound(soundId);
            }
        });
    }
    
    // Utility methods
    async deleteCombo(comboId) {
        try {
            const response = await fetch(`/api/combos/${comboId}`, {
                method: 'DELETE'
            });
            
            if (response.ok) {
                console.log('Combo deleted');
            }
        } catch (err) {
            console.error('Failed to delete combo:', err);
        }
    }

    editCombo(comboId) {
        const combo = this.combos.get(comboId);
        if (!combo) {
            console.error('Combo not found:', comboId);
            return;
        }

        // Show edit combo modal
        this.showEditComboModal(combo);
    }

    showEditComboModal(combo) {
        const modal = document.getElementById('edit-combo-modal');
        const sequenceDisplay = document.getElementById('edit-combo-sequence');
        const timingInput = document.getElementById('edit-combo-timing');
        const soundList = document.getElementById('edit-combo-sound-list');
        const soundSearch = document.getElementById('edit-combo-sound-search');

        // Store current combo being edited
        this.editingCombo = combo;

        // Display combo sequence
        let sequenceHtml = '';
        if (combo.sequence && combo.sequence.length > 0) {
            if (combo.sequence[0].keys) {
                // New step-based format
                sequenceHtml = combo.sequence.map(step => {
                    const stepText = step.keys.map(key => this.formatComboKey(key)).join('+');
                    return `<span class="combo-key">${stepText}</span>`;
                }).join(' <span class="combo-separator">→</span> ');
            } else {
                // Old format for backward compatibility
                const comboType = combo.combo_type || 'sequential';
                const separator = comboType === 'simultaneous' ? ' + ' : ' → ';
                sequenceHtml = combo.sequence.map(item => {
                    const keyText = item.code || item;
                    if (item.modifiers && item.modifiers.length > 0) {
                        const modText = item.modifiers.map(mod => mod.replace('Left', '').replace('Right', '')).join('+');
                        return `<span class="combo-key">${modText}+${keyText}</span>`;
                    }
                    return `<span class="combo-key">${keyText}</span>`;
                }).join(separator);
            }
        }
        sequenceDisplay.innerHTML = sequenceHtml;

        // Set timing value
        timingInput.value = combo.timing_window_ms || 1000;

        // Populate sound list
        this.populateEditComboSoundList();

        // Set up search functionality
        soundSearch.oninput = () => this.filterEditComboSounds();

        // Show modal
        modal.style.display = 'block';
    }

    populateEditComboSoundList() {
        const soundList = document.getElementById('edit-combo-sound-list');
        soundList.innerHTML = '';

        this.sounds.forEach((audioBuffer, soundId) => {
            const metadata = this.soundsMetadata.get(soundId);
            const soundItem = document.createElement('div');
            soundItem.className = 'modal-sound-item';
            soundItem.dataset.soundId = soundId;
            
            // Check if this sound is currently assigned
            if (this.editingCombo.sound_id === soundId) {
                soundItem.classList.add('selected');
            }

            const displayName = metadata ? metadata.name || metadata.filename : `Sound ${soundId.substring(0, 8)}`;
            soundItem.innerHTML = `
                <div class="sound-info">
                    <div class="sound-name">${displayName}</div>
                    <div class="sound-duration">${audioBuffer.duration.toFixed(1)}s</div>
                </div>
                <div class="sound-play-icon">▶</div>
            `;

            soundItem.onclick = () => {
                // Remove selection from other items
                soundList.querySelectorAll('.modal-sound-item').forEach(item => {
                    item.classList.remove('selected');
                });
                // Select this item
                soundItem.classList.add('selected');
                this.selectedSoundForEdit = soundId;
                // Play sound for preview
                this.playSound(soundId);
            };

            soundList.appendChild(soundItem);
        });
    }

    filterEditComboSounds() {
        const searchTerm = document.getElementById('edit-combo-sound-search').value.toLowerCase();
        const soundItems = document.querySelectorAll('#edit-combo-sound-list .modal-sound-item');

        soundItems.forEach(item => {
            const soundName = item.querySelector('.sound-name').textContent.toLowerCase();
            if (soundName.includes(searchTerm)) {
                item.style.display = 'flex';
            } else {
                item.style.display = 'none';
            }
        });
    }

    closeEditComboModal() {
        const modal = document.getElementById('edit-combo-modal');
        modal.style.display = 'none';
        this.editingCombo = null;
        this.selectedSoundForEdit = null;
    }

    async saveEditCombo() {
        if (!this.editingCombo) return;

        const timingInput = document.getElementById('edit-combo-timing');
        const timing = parseInt(timingInput.value) || 1000;
        const soundId = this.selectedSoundForEdit || this.editingCombo.sound_id;

        try {
            const response = await fetch('/api/combos', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    id: this.editingCombo.id,
                    layout_id: this.editingCombo.layout_id,
                    sequence: this.editingCombo.sequence,
                    timing_window_ms: timing,
                    sound_id: soundId,
                    combo_type: this.editingCombo.combo_type
                })
            });

            if (response.ok) {
                const updatedCombo = await response.json();
                console.log('Combo updated successfully:', updatedCombo);
                this.closeEditComboModal();
            } else {
                console.error('Failed to update combo:', response.status);
                alert('Failed to update combo. Please try again.');
            }
        } catch (err) {
            console.error('Error updating combo:', err);
            alert('Error updating combo. Please try again.');
        }
    }
    
    editSound(soundId) {
        const metadata = this.soundsMetadata.get(soundId);
        if (!metadata) {
            console.error('Sound metadata not found:', soundId);
            return;
        }

        this.showEditSoundModal(metadata);
    }

    showEditSoundModal(metadata) {
        const modal = document.getElementById('edit-sound-modal');
        const nameInput = document.getElementById('edit-sound-name');

        // Store current sound being edited
        this.editingSoundId = metadata.id;

        // Set current name
        nameInput.value = metadata.name || metadata.filename || '';

        // Show modal
        modal.style.display = 'block';
        nameInput.focus();
    }

    closeEditSoundModal() {
        const modal = document.getElementById('edit-sound-modal');
        modal.style.display = 'none';
        this.editingSoundId = null;
    }

    async saveEditSound() {
        if (!this.editingSoundId) return;

        const nameInput = document.getElementById('edit-sound-name');
        const newName = nameInput.value.trim();

        if (!newName) {
            alert('Please enter a sound name.');
            return;
        }

        try {
            const response = await fetch(`/api/sounds/${this.editingSoundId}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    name: newName
                })
            });

            if (response.ok) {
                const updatedSound = await response.json();
                console.log('Sound name updated successfully:', updatedSound);
                
                // Update local metadata
                const metadata = this.soundsMetadata.get(this.editingSoundId);
                if (metadata) {
                    metadata.name = newName;
                }
                
                // Update UI
                this.updateSoundLibrary();
                this.closeEditSoundModal();
            } else {
                console.error('Failed to update sound name:', response.status);
                alert('Failed to update sound name. Please try again.');
            }
        } catch (err) {
            console.error('Error updating sound name:', err);
            alert('Error updating sound name. Please try again.');
        }
    }

    async deleteSound(soundId) {
        const metadata = this.soundsMetadata.get(soundId);
        const soundName = metadata ? (metadata.name || metadata.filename) : 'this sound';
        
        if (!confirm(`Are you sure you want to delete "${soundName}"?`)) {
            return;
        }
        
        try {
            const response = await fetch(`/api/sounds/${soundId}`, {
                method: 'DELETE'
            });
            
            if (response.ok) {
                console.log('Sound deleted successfully');
                // Remove from local storage
                this.sounds.delete(soundId);
                this.soundsMetadata.delete(soundId);
                // Update UI
                this.updateSoundLibrary();
            } else {
                const errorText = await response.text();
                console.error('Failed to delete sound:', response.status, errorText);
                alert('Failed to delete sound');
            }
        } catch (err) {
            console.error('Failed to delete sound:', err);
            alert('Failed to delete sound');
        }
    }
    
    // Recording modal
    openRecordingModal() {
        document.getElementById('recording-modal').classList.add('active');
        // Clear any previous recording when opening modal
        this.clearRecording();
    }
    
    closeRecordingModal() {
        document.getElementById('recording-modal').classList.remove('active');
        // Stop any ongoing recording
        this.stopRecording();
        this.stopPlayback();
        // Clear recording data
        this.clearRecording();
        
        // Reset all modal UI state and force clear save status
        this.resetModalState();
        this.resetSaveStatus();
    }
    
    // Recording functionality
    setupRecordingEventListeners() {
        // Recording controls
        document.getElementById('record-toggle-btn').addEventListener('click', () => {
            if (this.isRecording) {
                this.stopRecording();
            } else {
                this.startRecording();
            }
        });
        
        document.getElementById('clear-record-btn').addEventListener('click', () => {
            this.clearRecording();
        });
        
        // Playback controls
        document.getElementById('play-btn').addEventListener('click', () => {
            this.playRecording();
        });
        
        document.getElementById('pause-btn').addEventListener('click', () => {
            this.pauseRecording();
        });
        
        document.getElementById('stop-playback-btn').addEventListener('click', () => {
            this.stopPlayback();
        });
        
        // Trim controls
        document.getElementById('start-trim').addEventListener('input', (e) => {
            this.updateTrimStart(parseFloat(e.target.value) / 100);
        });
        
        document.getElementById('end-trim').addEventListener('input', (e) => {
            this.updateTrimEnd(parseFloat(e.target.value) / 100);
        });
        
        // Save controls
        document.getElementById('save-audio-btn').addEventListener('click', () => {
            this.saveRecording();
        });
        
        // Waveform trim marker drag functionality
        this.setupTrimMarkerDrag();
    }
    
    async startRecording() {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ 
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    sampleRate: 44100
                }
            });
            
            this.recordedChunks = [];
            
            // Try different audio formats for better compatibility
            let mimeType = 'audio/webm;codecs=opus';
            if (!MediaRecorder.isTypeSupported(mimeType)) {
                mimeType = 'audio/webm';
                if (!MediaRecorder.isTypeSupported(mimeType)) {
                    mimeType = 'audio/mp4';
                    if (!MediaRecorder.isTypeSupported(mimeType)) {
                        mimeType = ''; // Use default
                    }
                }
            }
            
            this.mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
            console.log('Using MediaRecorder with mimeType:', mimeType || 'default');
            
            this.mediaRecorder.ondataavailable = (event) => {
                if (event.data.size > 0) {
                    this.recordedChunks.push(event.data);
                }
            };
            
            this.mediaRecorder.onstop = () => {
                this.processRecording();
                stream.getTracks().forEach(track => track.stop());
            };
            
            this.mediaRecorder.start(100); // Collect data every 100ms
            this.isRecording = true;
            this.recordingStartTime = Date.now();
            
            // Set up live visualization
            this.setupLiveVisualization(stream);
            
            // Update UI
            this.updateRecordingUI();
            this.startRecordingTimer();
            
            console.log('Recording started');
        } catch (err) {
            console.error('Failed to start recording:', err);
            alert('Failed to access microphone. Please check permissions.');
        }
    }
    
    stopRecording() {
        if (this.mediaRecorder && this.isRecording) {
            this.mediaRecorder.stop();
            this.isRecording = false;
            this.stopRecordingTimer();
            this.stopLiveVisualization();
            this.updateRecordingUI();
            console.log('Recording stopped');
        }
    }
    
    clearRecording() {
        this.stopRecording();
        this.stopPlayback();
        this.stopLiveVisualization();
        
        this.recordedChunks = [];
        this.recordedAudioBuffer = null;
        this.recordedBlob = null;
        this.trimStart = 0;
        this.trimEnd = 1;
        
        // Clear waveform
        this.clearWaveform();
        
        // Update UI
        this.updateRecordingUI();
        this.updateRecordingInfo();
        
        // Reset trim UI and markers
        this.resetTrimUI();
        
        // Reset timer display
        document.getElementById('record-timer').textContent = '00:00';
        
        console.log('Recording cleared');
    }
    
    resetModalState() {
        // Reset audio name input
        document.getElementById('audio-name').value = '';
        
        // Reset save status (only if not showing success message)
        const saveStatus = document.getElementById('save-status');
        const recordingToast = document.getElementById('recording-toast');
        const hasSuccessMessage = saveStatus.classList.contains('success');
        if (!hasSuccessMessage) {
            saveStatus.textContent = '';
            saveStatus.className = 'toast-content';
            recordingToast.style.display = 'none';
        }
        
        // Hide panels (toast is independent now)
        document.getElementById('playback-panel').style.display = 'none';
        document.getElementById('save-panel').style.display = 'none';
        
        // Reset any error messages or status indicators
        const recordingInfo = document.getElementById('recording-info');
        if (recordingInfo) {
            recordingInfo.textContent = '';
        }
        
        console.log('Modal state reset');
    }
    
    resetSaveStatus() {
        // Force reset save status (used when closing modal)
        const saveStatus = document.getElementById('save-status');
        const recordingToast = document.getElementById('recording-toast');
        saveStatus.textContent = '';
        saveStatus.className = 'toast-content';
        saveStatus.style.opacity = '1';
        saveStatus.style.transition = '';
        recordingToast.style.display = 'none';
    }
    
    setupSearchEventListeners() {
        // Modal sound search
        const modalSearchInput = document.getElementById('modal-sound-search');
        if (modalSearchInput) {
            modalSearchInput.addEventListener('input', (e) => {
                this.filterModalSounds(e.target.value);
            });
        }
        
        // Library sound search
        const librarySearchInput = document.getElementById('library-sound-search');
        if (librarySearchInput) {
            librarySearchInput.addEventListener('input', (e) => {
                this.filterLibrarySounds(e.target.value);
            });
        }
    }
    
    filterModalSounds(searchTerm) {
        const soundItems = document.querySelectorAll('#modal-sound-list .modal-sound-item');
        const lowerSearchTerm = searchTerm.toLowerCase();
        
        soundItems.forEach(item => {
            const soundName = item.querySelector('.sound-name').textContent.toLowerCase();
            const matches = soundName.includes(lowerSearchTerm);
            item.style.display = matches ? 'flex' : 'none';
        });
    }
    
    filterLibrarySounds(searchTerm) {
        const soundItems = document.querySelectorAll('#sound-list .sound-item');
        const lowerSearchTerm = searchTerm.toLowerCase();
        
        soundItems.forEach(item => {
            const soundName = item.querySelector('.sound-name').textContent.toLowerCase();
            const matches = soundName.includes(lowerSearchTerm);
            item.style.display = matches ? 'flex' : 'none';
        });
    }
    
    shouldBlockKeyboardCapture() {
        // Check if user is typing in a text field
        const activeElement = document.activeElement;
        const isTextInput = activeElement && (
            activeElement.matches('input[type="text"], input[type="search"], input[type="number"], textarea, [contenteditable]') ||
            (activeElement.tagName === 'INPUT' && !activeElement.type.match(/^(button|submit|reset|checkbox|radio)$/))
        );
        
        // Check if any modal is open
        const isModalOpen = document.querySelector('.modal.active') !== null;
        
        // Block if typing in text field or modal is open
        return isTextInput || isModalOpen;
    }
    
    showGlobalTooltip(event, text) {
        const tooltip = document.getElementById('global-tooltip');
        if (!tooltip || !text) return;
        
        tooltip.textContent = text;
        
        // Position tooltip first (invisibly) to get dimensions
        const rect = event.target.getBoundingClientRect();
        tooltip.style.left = `${rect.left}px`;
        tooltip.style.top = `${rect.bottom + 8}px`;
        tooltip.classList.add('visible');
        
        // Now get the actual dimensions and adjust position
        const tooltipRect = tooltip.getBoundingClientRect();
        
        let left = rect.left + rect.width / 2 - tooltipRect.width / 2;
        let top = rect.bottom + 8; // 8px below the key
        
        // Adjust if tooltip would go off the right edge
        if (left + tooltipRect.width > window.innerWidth - 10) {
            left = window.innerWidth - tooltipRect.width - 10;
        }
        
        // Adjust if tooltip would go off the left edge
        if (left < 10) {
            left = 10;
        }
        
        // If tooltip would go off the bottom, show it above the key instead
        if (top + tooltipRect.height > window.innerHeight - 10) {
            top = rect.top - tooltipRect.height - 8;
        }
        
        tooltip.style.left = `${left}px`;
        tooltip.style.top = `${top}px`;
    }
    
    hideGlobalTooltip() {
        const tooltip = document.getElementById('global-tooltip');
        if (tooltip) {
            tooltip.classList.remove('visible');
        }
    }
    
    async processRecording() {
        try {
            // Create blob from chunks with the correct MIME type
            const mimeType = this.mediaRecorder.mimeType || 'audio/webm';
            this.recordedBlob = new Blob(this.recordedChunks, { type: mimeType });
            
            console.log('Processing recording:', {
                blobSize: this.recordedBlob.size,
                blobType: this.recordedBlob.type,
                chunksCount: this.recordedChunks.length
            });
            
            // Convert to AudioBuffer for analysis and playback
            const arrayBuffer = await this.recordedBlob.arrayBuffer();
            console.log('ArrayBuffer size:', arrayBuffer.byteLength);
            
            this.recordedAudioBuffer = await this.audioContext.decodeAudioData(arrayBuffer);
            console.log('AudioBuffer decoded:', {
                duration: this.recordedAudioBuffer.duration,
                sampleRate: this.recordedAudioBuffer.sampleRate,
                channels: this.recordedAudioBuffer.numberOfChannels
            });
            
            // Update UI
            this.updateRecordingInfo();
            this.drawWaveform();
            this.updateTrimUI();
            
            // Show playback and save panels
            document.getElementById('playback-panel').style.display = 'block';
            document.getElementById('save-panel').style.display = 'block';
            
            // Initialize playback cursor position
            document.getElementById('playback-cursor').style.left = `${this.trimStart * 100}%`;
            
            // Test if the audio buffer can be played
            console.log('Testing audio buffer playback capability...');
            try {
                const testSource = this.audioContext.createBufferSource();
                testSource.buffer = this.recordedAudioBuffer;
                // Don't connect to destination - just test if it can be created
                console.log('Audio buffer is playable');
            } catch (playbackTestErr) {
                console.error('Audio buffer playback test failed:', playbackTestErr);
            }
            
            console.log('Recording processed successfully');
        } catch (err) {
            console.error('Failed to process recording:', err);
            alert('Failed to process recording');
        }
    }
    
    playRecording() {
        if (!this.recordedAudioBuffer) return;
        
        this.stopPlayback(); // Stop any existing playback
        
        try {
            this.playbackAudio = this.audioContext.createBufferSource();
            this.playbackAudio.buffer = this.createTrimmedBuffer();
            this.playbackAudio.connect(this.audioContext.destination);
            
            this.playbackAudio.onended = () => {
                this.stopPlayback();
            };
            
            this.playbackAudio.start();
            this.playbackStartTime = Date.now();
            
            // Update UI
            document.getElementById('play-btn').disabled = true;
            document.getElementById('pause-btn').disabled = false;
            
            // Start playback cursor animation
            this.startPlaybackCursor();
            
            console.log('Playback started');
        } catch (err) {
            console.error('Failed to play recording:', err);
        }
    }
    
    pauseRecording() {
        this.stopPlayback();
    }
    
    stopPlayback() {
        if (this.playbackAudio) {
            this.playbackAudio.stop();
            this.playbackAudio = null;
        }
        
        if (this.playbackTimer) {
            clearInterval(this.playbackTimer);
            this.playbackTimer = null;
        }
        
        // Update UI
        document.getElementById('play-btn').disabled = false;
        document.getElementById('pause-btn').disabled = true;
        
        // Reset playback cursor to trim start position
        document.getElementById('playback-cursor').style.left = `${this.trimStart * 100}%`;
    }
    
    createTrimmedBuffer() {
        if (!this.recordedAudioBuffer) return null;
        
        const originalBuffer = this.recordedAudioBuffer;
        const sampleRate = originalBuffer.sampleRate;
        const numberOfChannels = originalBuffer.numberOfChannels;
        
        const startSample = Math.floor(this.trimStart * originalBuffer.length);
        const endSample = Math.floor(this.trimEnd * originalBuffer.length);
        const trimmedLength = endSample - startSample;
        
        const trimmedBuffer = this.audioContext.createBuffer(
            numberOfChannels,
            trimmedLength,
            sampleRate
        );
        
        for (let channel = 0; channel < numberOfChannels; channel++) {
            const originalData = originalBuffer.getChannelData(channel);
            const trimmedData = trimmedBuffer.getChannelData(channel);
            
            for (let i = 0; i < trimmedLength; i++) {
                trimmedData[i] = originalData[startSample + i];
            }
        }
        
        return trimmedBuffer;
    }
    
    updateTrimStart(value) {
        this.trimStart = Math.max(0, Math.min(value, this.trimEnd - 0.01));
        this.updateTrimUI();
        this.updateTrimMarkers();
    }
    
    updateTrimEnd(value) {
        this.trimEnd = Math.max(this.trimStart + 0.01, Math.min(1, value));
        this.updateTrimUI();
        this.updateTrimMarkers();
    }
    
    updateTrimUI() {
        if (!this.recordedAudioBuffer) return;
        
        const duration = this.recordedAudioBuffer.duration;
        const startTime = this.trimStart * duration;
        const endTime = this.trimEnd * duration;
        const trimmedDuration = endTime - startTime;
        
        document.getElementById('start-time-display').textContent = `${startTime.toFixed(2)}s`;
        document.getElementById('end-time-display').textContent = `${endTime.toFixed(2)}s`;
        document.getElementById('trim-duration').textContent = `${trimmedDuration.toFixed(2)}s`;
        
        // Update slider values
        document.getElementById('start-trim').value = this.trimStart * 100;
        document.getElementById('end-trim').value = this.trimEnd * 100;
    }
    
    updateTrimMarkers() {
        const startMarker = document.getElementById('start-marker');
        const endMarker = document.getElementById('end-marker');
        
        startMarker.style.left = `${this.trimStart * 100}%`;
        endMarker.style.left = `${this.trimEnd * 100}%`;
        endMarker.style.transform = 'translateX(-4px)';
    }
    
    resetTrimUI() {
        // Reset trim sliders
        document.getElementById('start-trim').value = 0;
        document.getElementById('end-trim').value = 100;
        
        // Reset time displays
        document.getElementById('start-time-display').textContent = '0.00s';
        document.getElementById('end-time-display').textContent = '0.00s';
        document.getElementById('trim-duration').textContent = '0.00s';
        
        // Reset markers
        const startMarker = document.getElementById('start-marker');
        const endMarker = document.getElementById('end-marker');
        startMarker.style.left = '0%';
        endMarker.style.left = '100%';
        endMarker.style.transform = 'translateX(-4px)';
        
        // Reset playback cursor
        document.getElementById('playback-cursor').style.left = '0%';
    }
    
    startRecordingTimer() {
        this.recordingTimer = setInterval(() => {
            const elapsed = Date.now() - this.recordingStartTime;
            const minutes = Math.floor(elapsed / 60000);
            const seconds = Math.floor((elapsed % 60000) / 1000);
            document.getElementById('record-timer').textContent = 
                `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
        }, 1000);
    }
    
    stopRecordingTimer() {
        if (this.recordingTimer) {
            clearInterval(this.recordingTimer);
            this.recordingTimer = null;
        }
    }
    
    startPlaybackCursor() {
        if (!this.recordedAudioBuffer) return;
        
        const trimmedDuration = (this.trimEnd - this.trimStart) * this.recordedAudioBuffer.duration;
        
        this.playbackTimer = setInterval(() => {
            const elapsed = (Date.now() - this.playbackStartTime) / 1000;
            const progress = elapsed / trimmedDuration;
            
            if (progress >= 1) {
                this.stopPlayback();
                return;
            }
            
            // Position cursor within the trimmed region
            const cursorPosition = this.trimStart + (progress * (this.trimEnd - this.trimStart));
            document.getElementById('playback-cursor').style.left = `${cursorPosition * 100}%`;
        }, 50);
    }
    
    updateRecordingUI() {
        const toggleBtn = document.getElementById('record-toggle-btn');
        const clearBtn = document.getElementById('clear-record-btn');
        const statusIndicator = document.getElementById('status-indicator');
        const statusText = document.getElementById('status-text');
        
        if (this.isRecording) {
            toggleBtn.textContent = '⏹️ Stop Recording';
            toggleBtn.classList.add('recording');
            clearBtn.disabled = false; // Enable clear during recording
            statusIndicator.className = 'status-indicator recording';
            statusText.textContent = 'Recording...';
        } else {
            toggleBtn.textContent = '🎙️ Start Recording';
            toggleBtn.classList.remove('recording');
            // Enable clear button if there's recorded data OR recorded chunks
            clearBtn.disabled = !this.recordedBlob && this.recordedChunks.length === 0;
            statusIndicator.className = this.recordedBlob ? 'status-indicator ready' : 'status-indicator';
            statusText.textContent = this.recordedBlob ? 'Recording ready' : 'Ready to record';
        }
    }
    
    updateRecordingInfo() {
        if (this.recordedAudioBuffer) {
            const duration = this.recordedAudioBuffer.duration;
            const sampleRate = this.recordedAudioBuffer.sampleRate;
            const channels = this.recordedAudioBuffer.numberOfChannels;
            
            document.getElementById('total-duration').textContent = `${duration.toFixed(2)}s`;
            document.getElementById('sample-rate').textContent = `${sampleRate}Hz`;
            document.getElementById('channels').textContent = channels === 1 ? 'Mono' : 'Stereo';
            document.getElementById('audio-format').textContent = 'WebM/Opus';
        } else {
            document.getElementById('total-duration').textContent = '--';
            document.getElementById('sample-rate').textContent = '--';
            document.getElementById('channels').textContent = '--';
            document.getElementById('audio-format').textContent = '--';
        }
    }
    
    drawWaveform() {
        if (!this.recordedAudioBuffer) return;
        
        const canvas = document.getElementById('waveform-canvas');
        const ctx = canvas.getContext('2d');
        const width = canvas.width;
        const height = canvas.height;
        
        // Clear canvas
        ctx.clearRect(0, 0, width, height);
        
        // Get audio data (use first channel for mono display)
        const audioData = this.recordedAudioBuffer.getChannelData(0);
        const samples = audioData.length;
        const step = Math.ceil(samples / width);
        
        // Draw waveform
        ctx.beginPath();
        ctx.strokeStyle = '#667eea';
        ctx.lineWidth = 1;
        
        for (let i = 0; i < width; i++) {
            const sampleIndex = i * step;
            if (sampleIndex < samples) {
                const sample = audioData[sampleIndex];
                const x = i;
                const y = height / 2 + (sample * height / 2);
                
                if (i === 0) {
                    ctx.moveTo(x, y);
                } else {
                    ctx.lineTo(x, y);
                }
            }
        }
        
        ctx.stroke();
        
        // Hide placeholder
        document.getElementById('waveform-placeholder').style.display = 'none';
    }
    
    clearWaveform() {
        const canvas = document.getElementById('waveform-canvas');
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        
        // Show placeholder
        document.getElementById('waveform-placeholder').style.display = 'block';
        
        // Hide panels
        document.getElementById('playback-panel').style.display = 'none';
        document.getElementById('save-panel').style.display = 'none';
    }
    
    async saveRecording() {
        const audioName = document.getElementById('audio-name').value.trim();
        if (!audioName) {
            alert('Please enter a name for the recording');
            return;
        }
        
        // Check for duplicate names
        const existingNames = Array.from(this.soundsMetadata.values()).map(sound => sound.name).filter(name => name);
        
        if (existingNames.includes(audioName)) {
            alert(`A sound named "${audioName}" already exists. Please choose a different name.`);
            return;
        }
        
        if (!this.recordedAudioBuffer) {
            alert('No recording to save');
            return;
        }
        
        try {
            // Create trimmed audio blob - use the original format for better compatibility
            const trimmedBlob = await this.createTrimmedAudioBlob();
            
            console.log('Preparing to save recording:', {
                originalBlobType: this.recordedBlob.type,
                originalBlobSize: this.recordedBlob.size,
                trimmedBlobType: trimmedBlob.type,
                trimmedBlobSize: trimmedBlob.size,
                audioName: audioName
            });
            
            // Determine file extension based on the actual blob type
            let fileExtension;
            if (trimmedBlob.type.includes('webm')) {
                fileExtension = '.webm';
            } else if (trimmedBlob.type.includes('mp4')) {
                fileExtension = '.mp4';
            } else if (trimmedBlob.type.includes('wav')) {
                fileExtension = '.wav';
            } else {
                // Default fallback
                fileExtension = '.webm';
            }
            
            // Upload to backend
            const formData = new FormData();
            formData.append('audio', trimmedBlob, `${audioName}${fileExtension}`);
            formData.append('uploaded_by', 'recorder');
            
            console.log('FormData prepared, sending to server...');
            
            // Show saving message in independent toast
            const saveStatus = document.getElementById('save-status');
            const recordingToast = document.getElementById('recording-toast');
            saveStatus.textContent = 'Saving...';
            saveStatus.className = 'toast-content';
            recordingToast.style.display = 'block';
            
            const response = await fetch('/api/sounds/upload', {
                method: 'POST',
                body: formData
            });
            
            if (response.ok) {
                const result = await response.json();
                saveStatus.textContent = 'Saved successfully!';
                saveStatus.className = 'toast-content success';
                console.log('Recording saved:', result);
                
                // Test if the saved audio can be loaded
                console.log('Testing saved audio playback...');
                try {
                    const testResponse = await fetch(`/uploads/${result.file_path}`);
                    const testArrayBuffer = await testResponse.arrayBuffer();
                    const testAudioBuffer = await this.audioContext.decodeAudioData(testArrayBuffer);
                    console.log('Saved audio test successful:', {
                        duration: testAudioBuffer.duration,
                        sampleRate: testAudioBuffer.sampleRate,
                        channels: testAudioBuffer.numberOfChannels
                    });
                } catch (testErr) {
                    console.error('Saved audio test failed:', testErr);
                }
                
                // Clear the recording immediately after successful save (but keep modal open)
                this.clearRecording();
                
                // Clear the recording name for next recording
                document.getElementById('audio-name').value = '';
                
                // Keep success message for 5 seconds, then fade it out
                setTimeout(() => {
                    saveStatus.style.transition = 'opacity 0.5s ease-out';
                    saveStatus.style.opacity = '0';
                    setTimeout(() => {
                        saveStatus.textContent = '';
                        saveStatus.className = 'toast-content';
                        saveStatus.style.opacity = '1';
                        saveStatus.style.transition = '';
                        // Hide the entire toast container
                        recordingToast.style.display = 'none';
                    }, 500); // Wait for fade-out to complete
                }, 5000); // Show for 5 seconds
            } else {
                let errorMessage = `Upload failed: ${response.status}`;
                try {
                    const errorData = await response.json();
                    errorMessage = errorData.error || errorMessage;
                } catch (e) {
                    // If JSON parsing fails, try text
                    try {
                        const errorText = await response.text();
                        errorMessage = `Upload failed: ${response.status} - ${errorText}`;
                    } catch (e2) {
                        // Use default message
                    }
                }
                console.error('Upload failed:', errorMessage);
                throw new Error(errorMessage);
            }
        } catch (err) {
            console.error('Failed to save recording:', err);
            const saveStatus = document.getElementById('save-status');
            const recordingToast = document.getElementById('recording-toast');
            saveStatus.textContent = `Failed to save: ${err.message}`;
            saveStatus.className = 'toast-content error';
            recordingToast.style.display = 'block';
        }
    }
    
    async audioBufferToBlob(audioBuffer) {
        console.log('🎵 Creating WAV blob from AudioBuffer:', {
            length: audioBuffer.length,
            sampleRate: audioBuffer.sampleRate,
            numberOfChannels: audioBuffer.numberOfChannels,
            duration: audioBuffer.duration
        });
        
        const length = audioBuffer.length;
        const sampleRate = audioBuffer.sampleRate;
        const numberOfChannels = audioBuffer.numberOfChannels;
        const bytesPerSample = 2; // 16-bit
        const blockAlign = numberOfChannels * bytesPerSample;
        const byteRate = sampleRate * blockAlign;
        const dataSize = length * blockAlign;
        const bufferSize = 44 + dataSize;
        
        console.log('🎵 WAV parameters:', {
            dataSize,
            bufferSize,
            blockAlign,
            byteRate
        });
        
        const arrayBuffer = new ArrayBuffer(bufferSize);
        const view = new DataView(arrayBuffer);
        
        // Helper function to write strings
        const writeString = (offset, string) => {
            for (let i = 0; i < string.length; i++) {
                view.setUint8(offset + i, string.charCodeAt(i));
            }
        };
        
        // WAV header (44 bytes)
        writeString(0, 'RIFF');                          // ChunkID
        view.setUint32(4, bufferSize - 8, true);         // ChunkSize
        writeString(8, 'WAVE');                          // Format
        writeString(12, 'fmt ');                         // Subchunk1ID
        view.setUint32(16, 16, true);                    // Subchunk1Size (PCM)
        view.setUint16(20, 1, true);                     // AudioFormat (PCM)
        view.setUint16(22, numberOfChannels, true);      // NumChannels
        view.setUint32(24, sampleRate, true);            // SampleRate
        view.setUint32(28, byteRate, true);              // ByteRate
        view.setUint16(32, blockAlign, true);            // BlockAlign
        view.setUint16(34, 16, true);                    // BitsPerSample
        writeString(36, 'data');                         // Subchunk2ID
        view.setUint32(40, dataSize, true);              // Subchunk2Size
        
        // Convert and interleave audio data to 16-bit PCM
        let offset = 44;
        for (let i = 0; i < length; i++) {
            for (let channel = 0; channel < numberOfChannels; channel++) {
                const sample = audioBuffer.getChannelData(channel)[i];
                // Clamp to [-1, 1] and convert to 16-bit signed integer
                const clampedSample = Math.max(-1, Math.min(1, sample));
                const intSample = Math.round(clampedSample * 32767);
                view.setInt16(offset, intSample, true);
                offset += 2;
            }
        }
        
        console.log('🎵 WAV blob created successfully:', {
            finalSize: arrayBuffer.byteLength,
            expectedSize: bufferSize
        });
        
        // Quick validation of WAV header
        const headerCheck = new DataView(arrayBuffer);
        const riffCheck = String.fromCharCode(
            headerCheck.getUint8(0),
            headerCheck.getUint8(1),
            headerCheck.getUint8(2),
            headerCheck.getUint8(3)
        );
        const waveCheck = String.fromCharCode(
            headerCheck.getUint8(8),
            headerCheck.getUint8(9),
            headerCheck.getUint8(10),
            headerCheck.getUint8(11)
        );
        
        console.log('🎵 WAV header validation:', {
            riffHeader: riffCheck,
            waveHeader: waveCheck,
            isValid: riffCheck === 'RIFF' && waveCheck === 'WAVE'
        });
        
        return new Blob([arrayBuffer], { type: 'audio/wav' });
    }
    
    setupLiveVisualization(stream) {
        try {
            // Create analyser node for live visualization
            this.liveAnalyser = this.audioContext.createAnalyser();
            this.liveAnalyser.fftSize = 256;
            this.liveAnalyser.smoothingTimeConstant = 0.8;
            
            // Create source from microphone stream
            const source = this.audioContext.createMediaStreamSource(stream);
            source.connect(this.liveAnalyser);
            
            // Create data array for frequency data
            this.liveDataArray = new Uint8Array(this.liveAnalyser.frequencyBinCount);
            
            // Start live visualization
            this.startLiveVisualization();
            
            console.log('Live visualization setup complete');
        } catch (err) {
            console.error('Failed to setup live visualization:', err);
        }
    }
    
    startLiveVisualization() {
        const canvas = document.getElementById('waveform-canvas');
        const ctx = canvas.getContext('2d');
        const width = canvas.width;
        const height = canvas.height;
        
        // Hide placeholder during live visualization
        document.getElementById('waveform-placeholder').style.display = 'none';
        
        const drawLiveWaveform = () => {
            if (!this.isRecording || !this.liveAnalyser) {
                return;
            }
            
            // Get frequency data
            this.liveAnalyser.getByteFrequencyData(this.liveDataArray);
            
            // Clear canvas
            ctx.clearRect(0, 0, width, height);
            
            // Draw live frequency bars
            ctx.fillStyle = '#667eea';
            const barWidth = width / this.liveDataArray.length;
            
            for (let i = 0; i < this.liveDataArray.length; i++) {
                const barHeight = (this.liveDataArray[i] / 255) * height;
                const x = i * barWidth;
                const y = height - barHeight;
                
                ctx.fillRect(x, y, barWidth - 1, barHeight);
            }
            
            // Continue animation
            this.liveVisualizationTimer = requestAnimationFrame(drawLiveWaveform);
        };
        
        drawLiveWaveform();
    }
    
    stopLiveVisualization() {
        if (this.liveVisualizationTimer) {
            cancelAnimationFrame(this.liveVisualizationTimer);
            this.liveVisualizationTimer = null;
        }
        
        if (this.liveAnalyser) {
            this.liveAnalyser = null;
            this.liveDataArray = null;
        }
        
        console.log('Live visualization stopped');
    }
    
    async createTrimmedAudioBlob() {
        // If no trimming is needed (full audio), return original blob
        if (this.trimStart === 0 && this.trimEnd === 1) {
            console.log('🎙️ No trimming needed, returning original blob:', {
                type: this.recordedBlob.type,
                size: this.recordedBlob.size
            });
            return this.recordedBlob;
        }
        
        console.log('🎙️ Trimming needed, using MediaRecorder re-recording approach');
        
        // For trimmed audio, use MediaRecorder to re-record the trimmed portion
        // This ensures we get a properly formatted audio file
        return await this.rerecordTrimmedAudio();
    }
    
    async rerecordTrimmedAudio() {
        console.log('🎙️ Starting re-recording of trimmed audio...');
        
        const originalBuffer = this.recordedAudioBuffer;
        const sampleRate = originalBuffer.sampleRate;
        const numberOfChannels = originalBuffer.numberOfChannels;
        
        const startSample = Math.floor(this.trimStart * originalBuffer.length);
        const endSample = Math.floor(this.trimEnd * originalBuffer.length);
        const trimmedLength = endSample - startSample;
        
        console.log('🎙️ Trimming parameters:', {
            originalLength: originalBuffer.length,
            originalDuration: originalBuffer.duration,
            trimStart: this.trimStart,
            trimEnd: this.trimEnd,
            startSample,
            endSample,
            trimmedLength,
            trimmedDuration: trimmedLength / sampleRate
        });
        
        // Create a new AudioBuffer with the trimmed data
        const trimmedBuffer = this.audioContext.createBuffer(
            numberOfChannels,
            trimmedLength,
            sampleRate
        );
        
        // Copy the trimmed portion of each channel
        for (let channel = 0; channel < numberOfChannels; channel++) {
            const originalChannelData = originalBuffer.getChannelData(channel);
            const trimmedChannelData = trimmedBuffer.getChannelData(channel);
            
            for (let i = 0; i < trimmedLength; i++) {
                trimmedChannelData[i] = originalChannelData[startSample + i];
            }
        }
        
        console.log('🎙️ Trimmed buffer created, now re-recording with MediaRecorder...');
        
        // Create an OfflineAudioContext to render the trimmed audio
        const offlineContext = new OfflineAudioContext(
            numberOfChannels,
            trimmedLength,
            sampleRate
        );
        
        // Create a MediaStreamDestination to capture the audio
        const destination = this.audioContext.createMediaStreamDestination();
        
        // Create a buffer source and connect it
        const source = this.audioContext.createBufferSource();
        source.buffer = trimmedBuffer;
        source.connect(destination);
        
        // Set up MediaRecorder to capture the stream
        const mediaRecorder = new MediaRecorder(destination.stream, {
            mimeType: this.recordedBlob.type // Use the same format as original
        });
        
        const chunks = [];
        
        return new Promise((resolve, reject) => {
            mediaRecorder.ondataavailable = (event) => {
                if (event.data.size > 0) {
                    chunks.push(event.data);
                }
            };
            
            mediaRecorder.onstop = () => {
                const rerecordedBlob = new Blob(chunks, { type: this.recordedBlob.type });
                console.log('🎙️ Re-recording complete:', {
                    type: rerecordedBlob.type,
                    size: rerecordedBlob.size,
                    originalType: this.recordedBlob.type
                });
                resolve(rerecordedBlob);
            };
            
            mediaRecorder.onerror = (error) => {
                console.error('🎙️ Re-recording failed:', error);
                reject(error);
            };
            
            // Start recording and play the trimmed audio
            mediaRecorder.start();
            source.start(0);
            
            // Stop recording after the duration of the trimmed audio
            const duration = trimmedLength / sampleRate * 1000; // Convert to milliseconds
            setTimeout(() => {
                mediaRecorder.stop();
                source.disconnect();
            }, duration + 100); // Add small buffer
        });
    }
    
    setupTrimMarkerDrag() {
        const startMarker = document.getElementById('start-marker');
        const endMarker = document.getElementById('end-marker');
        const waveformDisplay = document.getElementById('waveform-display');
        
        let isDragging = false;
        let dragTarget = null;
        
        const startDrag = (e, marker) => {
            e.preventDefault();
            isDragging = true;
            dragTarget = marker;
            document.body.style.cursor = 'ew-resize';
            
            // Add global mouse move and up listeners
            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
        };
        
        const onMouseMove = (e) => {
            if (!isDragging || !dragTarget || !this.recordedAudioBuffer) return;
            
            const rect = waveformDisplay.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const percentage = Math.max(0, Math.min(1, x / rect.width));
            
            if (dragTarget === startMarker) {
                this.updateTrimStart(percentage);
            } else if (dragTarget === endMarker) {
                this.updateTrimEnd(percentage);
            }
        };
        
        const onMouseUp = () => {
            isDragging = false;
            dragTarget = null;
            document.body.style.cursor = '';
            
            // Remove global listeners
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
        };
        
        // Add mouse down listeners to markers
        startMarker.addEventListener('mousedown', (e) => startDrag(e, startMarker));
        endMarker.addEventListener('mousedown', (e) => startDrag(e, endMarker));
        
        // Also allow clicking on the waveform to set markers
        waveformDisplay.addEventListener('click', (e) => {
            if (!this.recordedAudioBuffer) return;
            
            const rect = waveformDisplay.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const percentage = Math.max(0, Math.min(1, x / rect.width));
            
            // Determine which marker to move based on proximity
            const startDistance = Math.abs(percentage - this.trimStart);
            const endDistance = Math.abs(percentage - this.trimEnd);
            
            if (startDistance < endDistance) {
                this.updateTrimStart(percentage);
            } else {
                this.updateTrimEnd(percentage);
            }
        });
    }
}

// Initialize the application
document.addEventListener('DOMContentLoaded', () => {
    new KeyboardSoundInstrument();
});

// Focus the body to enable keyboard capture
document.body.focus();
document.body.setAttribute('tabindex', '0');
