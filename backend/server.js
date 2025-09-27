const express = require('express');
const WebSocket = require('ws');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs').promises;
const path = require('path');
const cors = require('cors');

// UUID generator fallback for older Node.js versions
function generateUUID() {
    if (crypto.randomUUID) {
        return crypto.randomUUID();
    }
    // Fallback UUID v4 generator
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        const r = Math.random() * 16 | 0;
        const v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(express.static(path.join(__dirname, '../frontend/dist')));

// Data file paths
const DATA_DIR = path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const SOUNDS_FILE = path.join(DATA_DIR, 'sounds.json');
const LAYOUTS_FILE = path.join(DATA_DIR, 'layouts.json');
const COMBOS_FILE = path.join(DATA_DIR, 'combos.json');
const APP_STATE_FILE = path.join(DATA_DIR, 'app-state.json');

// In-memory data
let soundsData = { sounds: [] };
let layoutsData = { layouts: [] };
let combosData = { combos: [] };
let appState = { current_layout_id: null, updated_at: new Date().toISOString() };

// WebSocket clients
const clients = new Set();

// Initialize data directories and files
async function initializeData() {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.mkdir(UPLOADS_DIR, { recursive: true });
    
    // Load or create data files
    try {
      soundsData = JSON.parse(await fs.readFile(SOUNDS_FILE, 'utf8'));
    } catch (err) {
      await saveData(SOUNDS_FILE, soundsData);
    }
    
    try {
      layoutsData = JSON.parse(await fs.readFile(LAYOUTS_FILE, 'utf8'));
      
      // Migration: Add stick_mapping to existing layouts that don't have it
      let needsSave = false;
      layoutsData.layouts.forEach(layout => {
        if (!layout.stick_mapping) {
          layout.stick_mapping = { base: {} };
          needsSave = true;
        }
      });
      
      if (needsSave) {
        await saveData(LAYOUTS_FILE, layoutsData);
        console.log('Migrated existing layouts to include stick_mapping');
      }
    } catch (err) {
      // Create default unified layout
      layoutsData = {
        layouts: [
          {
            id: 'default-layout',
            name: 'Default Layout',
            keyboard_mapping: {
              base: {},
              ctrl: {},
              shift: {},
              ctrl_shift: {}
            },
            gamepad_mapping: {
              base: {},
              ctrl: {},
              shift: {},
              ctrl_shift: {}
            },
            stick_mapping: {
              base: {}
            },
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          }
        ]
      };
      await saveData(LAYOUTS_FILE, layoutsData);
    }
    
    try {
      combosData = JSON.parse(await fs.readFile(COMBOS_FILE, 'utf8'));
    } catch (err) {
      await saveData(COMBOS_FILE, combosData);
    }
    
    try {
      appState = JSON.parse(await fs.readFile(APP_STATE_FILE, 'utf8'));
    } catch (err) {
      appState.current_layout_id = layoutsData.layouts[0]?.id || null;
      await saveData(APP_STATE_FILE, appState);
    }
    
    console.log('Data initialized successfully');
  } catch (err) {
    console.error('Failed to initialize data:', err);
  }
}

// Save data to file atomically
async function saveData(filePath, data) {
  const tempPath = filePath + '.tmp';
  await fs.writeFile(tempPath, JSON.stringify(data, null, 2));
  await fs.rename(tempPath, filePath);
}

// Broadcast to all WebSocket clients
function broadcast(message) {
  const messageStr = JSON.stringify(message);
  clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(messageStr);
    }
  });
}

// File upload configuration
const storage = multer.diskStorage({
  destination: UPLOADS_DIR,
  filename: (req, file, cb) => {
    // Generate hash-based filename
    const hash = crypto.createHash('md5').update(file.originalname + Date.now()).digest('hex');
    const ext = path.extname(file.originalname);
    cb(null, hash + ext);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (req, file, cb) => {
    console.log('File filter check:', {
      originalname: file.originalname,
      mimetype: file.mimetype,
      fieldname: file.fieldname
    });
    
    const allowedTypes = [
      'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp3', 'audio/webm', 
      'audio/mp4', 'audio/aac', 'audio/x-wav', 'audio/wave',
      // Add some common variations and fallbacks
      'application/octet-stream' // Sometimes audio files are sent with this generic type
    ];
    
    // Check if it's an audio file by MIME type or file extension
    const isAudioMimeType = allowedTypes.includes(file.mimetype);
    const hasAudioExtension = /\.(mp3|wav|ogg|webm|mp4|aac|m4a)$/i.test(file.originalname);
    
    if (isAudioMimeType || hasAudioExtension) {
      console.log('File accepted:', file.originalname);
      cb(null, true);
    } else {
      console.log('File rejected - invalid type:', {
        mimetype: file.mimetype,
        filename: file.originalname,
        allowedTypes: allowedTypes
      });
      cb(new Error(`Invalid file type. Received: ${file.mimetype}. Only audio files are allowed.`));
    }
  }
});

// REST API Routes

// Get app state
app.get('/api/app-state', (req, res) => {
  res.json(appState);
});

// Update app state
app.post('/api/app-state', async (req, res) => {
  try {
    appState = { ...appState, ...req.body, updated_at: new Date().toISOString() };
    await saveData(APP_STATE_FILE, appState);
    
    // Broadcast layout change to all clients
    broadcast({
      type: 'layout_changed',
      layout_id: appState.current_layout_id
    });
    
    res.json(appState);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get all sounds
app.get('/api/sounds', (req, res) => {
  res.json(soundsData);
});

// Upload sound with error handling middleware
app.post('/api/sounds/upload', (req, res, next) => {
  upload.single('audio')(req, res, (err) => {
    if (err) {
      console.error('Multer upload error:', err);
      return res.status(400).json({ error: `Upload failed: ${err.message}` });
    }
    next();
  });
}, async (req, res) => {
  try {
    console.log('Upload request received:', {
      hasFile: !!req.file,
      fileInfo: req.file ? {
        originalname: req.file.originalname,
        mimetype: req.file.mimetype,
        size: req.file.size,
        filename: req.file.filename
      } : null,
      uploadedBy: req.body.uploaded_by
    });

    if (!req.file) {
      console.error('No file uploaded');
      return res.status(400).json({ error: 'No file uploaded' });
    }
    
    // Calculate file hash for deduplication
    const fileBuffer = await fs.readFile(req.file.path);
    const hash = crypto.createHash('md5').update(fileBuffer).digest('hex');
    
    console.log('File hash calculated:', hash);
    
    // Extract name from filename (remove extension)
    const soundName = path.parse(req.file.originalname).name;
    
    // Check if sound already exists by hash
    const existingSound = soundsData.sounds.find(s => s.hash === hash);
    if (existingSound) {
      console.log('Sound already exists, returning existing:', existingSound.id);
      // Delete the uploaded file since we already have it
      await fs.unlink(req.file.path);
      return res.json(existingSound);
    }
    
    // Check if a sound with the same name already exists
    const existingNameSound = soundsData.sounds.find(s => s.name === soundName);
    
    if (existingNameSound) {
      console.log('Sound with same name already exists:', soundName);
      // Delete the uploaded file
      await fs.unlink(req.file.path);
      return res.status(400).json({ 
        error: `A sound named "${soundName}" already exists. Please choose a different name.` 
      });
    }
    
    // Create new sound entry
    const sound = {
      id: generateUUID(),
      hash,
      name: soundName,
      filename: req.file.originalname,
      mime: req.file.mimetype,
      file_path: req.file.filename,
      uploaded_by: req.body.uploaded_by || 'anonymous',
      created_at: new Date().toISOString()
    };
    
    console.log('Creating new sound entry:', sound);
    
    soundsData.sounds.push(sound);
    await saveData(SOUNDS_FILE, soundsData);
    
    console.log('Sound saved to database, broadcasting to clients');
    
    // Broadcast new sound to all clients
    broadcast({
      type: 'sound_added',
      sound
    });
    
    console.log('Upload successful:', sound.id);
    res.json(sound);
  } catch (err) {
    console.error('Upload error:', err);
    
    // Clean up uploaded file if it exists
    if (req.file && req.file.path) {
      try {
        await fs.unlink(req.file.path);
        console.log('Cleaned up uploaded file after error');
      } catch (cleanupErr) {
        console.error('Failed to cleanup uploaded file:', cleanupErr);
      }
    }
    
    res.status(500).json({ error: err.message });
  }
});

// Delete sound
app.delete('/api/sounds/:id', async (req, res) => {
  try {
    const soundId = req.params.id;
    console.log('Delete sound request for:', soundId);
    
    const soundIndex = soundsData.sounds.findIndex(s => s.id === soundId);
    if (soundIndex === -1) {
      return res.status(404).json({ error: 'Sound not found' });
    }
    
    const sound = soundsData.sounds[soundIndex];
    
    // Delete the file from filesystem
    try {
      await fs.unlink(path.join(UPLOADS_DIR, sound.file_path));
      console.log('Sound file deleted:', sound.file_path);
    } catch (fileErr) {
      console.warn('Could not delete sound file:', fileErr.message);
      // Continue with database deletion even if file deletion fails
    }
    
    // Remove from database
    soundsData.sounds.splice(soundIndex, 1);
    await saveData(SOUNDS_FILE, soundsData);
    
    console.log('Sound deleted from database:', soundId);
    
    // Broadcast sound deletion to all clients
    broadcast({
      type: 'sound_deleted',
      sound_id: soundId
    });
    
    res.json({ message: 'Sound deleted successfully', sound: sound });
  } catch (err) {
    console.error('Delete sound error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Update sound name
app.patch('/api/sounds/:id', async (req, res) => {
  try {
    const soundId = req.params.id;
    const { name } = req.body;
    
    console.log('Update sound name request for:', soundId, 'new name:', name);
    
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Name is required' });
    }
    
    const soundIndex = soundsData.sounds.findIndex(s => s.id === soundId);
    if (soundIndex === -1) {
      return res.status(404).json({ error: 'Sound not found' });
    }
    
    // Check if another sound already has this name
    const existingSound = soundsData.sounds.find(s => s.id !== soundId && s.name === name.trim());
    if (existingSound) {
      return res.status(400).json({ error: `A sound named "${name.trim()}" already exists` });
    }
    
    // Update the sound name
    soundsData.sounds[soundIndex].name = name.trim();
    await saveData(SOUNDS_FILE, soundsData);
    
    console.log('Sound name updated:', soundId, 'to:', name.trim());
    
    // Broadcast sound update to all clients
    broadcast({
      type: 'sound_updated',
      sound: soundsData.sounds[soundIndex]
    });
    
    res.json(soundsData.sounds[soundIndex]);
  } catch (err) {
    console.error('Update sound name error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Get all layouts
app.get('/api/layouts', (req, res) => {
  res.json(layoutsData);
});

// Create/update layout
app.post('/api/layouts', async (req, res) => {
  try {
    const { id, name, keyboard_mapping, gamepad_mapping, stick_mapping } = req.body;
    
    let layout;
    const existingIndex = layoutsData.layouts.findIndex(l => l.id === id);
    
    if (existingIndex >= 0) {
      // Update existing layout
      layout = {
        ...layoutsData.layouts[existingIndex],
        name: name || layoutsData.layouts[existingIndex].name,
        keyboard_mapping: keyboard_mapping || layoutsData.layouts[existingIndex].keyboard_mapping,
        gamepad_mapping: gamepad_mapping || layoutsData.layouts[existingIndex].gamepad_mapping,
        stick_mapping: stick_mapping || layoutsData.layouts[existingIndex].stick_mapping,
        updated_at: new Date().toISOString()
      };
      layoutsData.layouts[existingIndex] = layout;
    } else {
      // Create new layout
      layout = {
        id: id || generateUUID(),
        name,
        keyboard_mapping: keyboard_mapping || {
          base: {},
          ctrl: {},
          shift: {},
          ctrl_shift: {}
        },
        gamepad_mapping: gamepad_mapping || {
          base: {},
          ctrl: {},
          shift: {},
          ctrl_shift: {}
        },
        stick_mapping: stick_mapping || {
          base: {}
        },
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      layoutsData.layouts.push(layout);
    }
    
    await saveData(LAYOUTS_FILE, layoutsData);
    
    // Broadcast layout update
    broadcast({
      type: 'layout_updated',
      layout
    });
    
    res.json(layout);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete layout
app.delete('/api/layouts/:id', async (req, res) => {
  try {
    const layoutId = req.params.id;
    const layoutIndex = layoutsData.layouts.findIndex(l => l.id === layoutId);
    
    if (layoutIndex === -1) {
      return res.status(404).json({ error: 'Layout not found' });
    }
    
    // Don't allow deleting if it's the current layout
    if (appState.current_layout_id === layoutId) {
      return res.status(400).json({ error: 'Cannot delete the currently active layout' });
    }
    
    // Remove the layout
    const deletedLayout = layoutsData.layouts.splice(layoutIndex, 1)[0];
    await saveData(LAYOUTS_FILE, layoutsData);
    
    // Broadcast layout deletion
    broadcast({
      type: 'layout_deleted',
      layout_id: layoutId
    });
    
    res.json({ message: 'Layout deleted successfully', layout: deletedLayout });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get all combos
app.get('/api/combos', (req, res) => {
  res.json(combosData);
});

// Create/update combo
app.post('/api/combos', async (req, res) => {
  try {
    const { id, layout_id, sequence, timing_window_ms, sound_id, combo_type } = req.body;
    
    let combo;
    const existingIndex = combosData.combos.findIndex(c => c.id === id);
    
    if (existingIndex >= 0) {
      // Update existing combo
      combo = {
        ...combosData.combos[existingIndex],
        sequence: sequence || combosData.combos[existingIndex].sequence,
        timing_window_ms: timing_window_ms || combosData.combos[existingIndex].timing_window_ms,
        sound_id: sound_id || combosData.combos[existingIndex].sound_id,
        combo_type: combo_type || combosData.combos[existingIndex].combo_type,
        updated_at: new Date().toISOString()
      };
      combosData.combos[existingIndex] = combo;
    } else {
      // Create new combo
      combo = {
        id: id || generateUUID(),
        layout_id,
        sequence,
        timing_window_ms: timing_window_ms || 200,
        sound_id,
        combo_type: combo_type || 'sequential', // 'sequential' or 'simultaneous'
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      combosData.combos.push(combo);
    }
    
    await saveData(COMBOS_FILE, combosData);
    
    // Broadcast combo update
    broadcast({
      type: 'combo_updated',
      combo
    });
    
    res.json(combo);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete combo
app.delete('/api/combos/:id', async (req, res) => {
  try {
    const { id } = req.params;
    combosData.combos = combosData.combos.filter(c => c.id !== id);
    await saveData(COMBOS_FILE, combosData);
    
    broadcast({
      type: 'combo_deleted',
      combo_id: id
    });
    
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create HTTP server
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT} and accessible from external machines`);
});

// WebSocket server
const wss = new WebSocket.Server({ server });

wss.on('connection', (ws) => {
  console.log('Client connected');
  clients.add(ws);
  
  // Send initial data to new client
  ws.send(JSON.stringify({
    type: 'initial_data',
    app_state: appState,
    sounds: soundsData.sounds,
    layouts: layoutsData.layouts,
    combos: combosData.combos
  }));
  
  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      
      switch (data.type) {
        case 'key_press':
        case 'key_release':
        case 'button_press':
        case 'stick_direction':
        case 'combo_triggered':
          // Broadcast input events to all clients
          broadcast({
            type: 'play_sound',
            input_type: data.input_type,
            key: data.key,
            sound_id: data.sound_id,
            timestamp: Date.now()
          });
          break;
          
        default:
          console.log('Unknown message type:', data.type);
      }
    } catch (err) {
      console.error('Error processing WebSocket message:', err);
    }
  });
  
  ws.on('close', () => {
    console.log('Client disconnected');
    clients.delete(ws);
  });
  
  ws.on('error', (err) => {
    console.error('WebSocket error:', err);
    clients.delete(ws);
  });
});

// Initialize data on startup
initializeData();

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('Shutting down server...');
  wss.close();
  server.close();
  process.exit(0);
});
