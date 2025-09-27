# Project Concept

Web-based, real-time, multi-client keyboard-to-sound instrument with QWERTY keyboard and DualShock 4 controller support, featuring key combinations and modifier-based layout switching.

## Main Components

1. **Input listeners**: captures physical key presses, gamepad button presses, and key combinations; plays sounds
2. **Keyboard capture**: prevents browser default behaviors (shortcuts, navigation) when app is focused
3. **Sound configuration**: assign sounds to keys/buttons/combos (upload or select from backend library)
4. **Virtual interfaces**: QWERTY keyboard and DualShock 4 controller UI for visual feedback and assignment
5. **Combo system**: detect and handle multi-key/button combinations with user-friendly configuration
6. **Modifier layouts**: Ctrl/Shift keys switch to different sound layouts dynamically

---

## Functional Requirements

### 1. Global, shared state

- All clients share the same key-to-sound mappings and layouts
- Only one client is assumed to be sending keyboard inputs at any moment
- Layout switching is global

### 2. Sound files

- Stored centrally on the backend, persistent across sessions
- Deduplicated by hash; multiple keys or clients can reuse the same sound
- Clients pre-load ALL sounds in the library (not just active layout)
- Progress visualization: per-sound and overall load status displayed to clients
- New sounds added to backend propagate to all clients, triggering downloads and decoding

### 3. Input interaction

- **QWERTY virtual keyboard**: keys display assigned sound names, visual feedback for modifier states (Ctrl/Shift)
- **Virtual DualShock 4 controller**: buttons display assigned sound names, supports full DS4 layout (D-pad, face buttons, shoulder buttons, triggers, touchpad, sticks)
- **Key combination system**: 
  - Visual combo builder interface for creating multi-key/button sequences (including repeated keys, e.g., 'right' pressed 5 times)
  - Drag-and-drop combo assignment with timing tolerance configuration
  - Support for both sequential different keys and repeated same key patterns
  - Combo preview and testing functionality
- **Modifier key layouts**:
  - Ctrl/Shift keys instantly switch to different sound layouts
  - Visual indication of active modifier state
  - Independent sound mappings for base, Ctrl, Shift, and Ctrl+Shift states
- **Layout management system**:
  - Create new layouts from scratch or by duplicating existing ones
  - Edit layout names and properties through dedicated management UI
  - Delete layouts (with protection against deleting the currently active layout)
  - Layout organization panel showing all available layouts with metadata (input type, mapping count)
  - Quick layout switching via dropdown selector
  - Support for both keyboard and gamepad layout types
  - Copy mappings from existing layouts when creating new ones
- Modal interface for assigning inputs:
  - Single keys/buttons
  - Multi-key/button combinations
  - Select from backend library or upload new sound
- Keys/buttons/combos with sounds not yet decoded show "loading" indicator
- Input method switcher to toggle between keyboard and gamepad layouts

### 4. Playback & synchronization

- Low-latency, WebSocket-based relay of input events → play events:
  - Single key/button presses
  - Key combinations with timing validation
  - Modifier state changes (Ctrl/Shift layout switching)
- Clients play sounds using preloaded AudioBuffers
- Combo detection with configurable timing windows (e.g., 200ms for sequential inputs, including repeated key patterns)
- Modifier key state tracking for dynamic layout switching
- Optimistic local playback optional; server broadcasts events to synchronize all clients
- Only one client assumed to be sending input; simultaneous multi-client input not required
- DualShock 4 integration via Gamepad API for detecting controller and button states

### 5. UX considerations

- Layout switcher (global) with modifier layout variants
- Input method switcher (keyboard/DualShock 4 view)
- **Layout management panel**:
  - "New Layout" and "Duplicate Current" action buttons
  - List of all layouts with metadata (name, input type, mapping count)
  - Edit/delete buttons for each layout with current layout protection
  - Modal form for creating/editing layouts with name, input type, and base template selection
- **Combo configuration UI**:
  - Visual combo builder with drag-and-drop interface
  - Support for creating repeated key sequences (e.g., right→right→right→right→right)
  - Timing adjustment sliders for combo detection
  - Combo testing area with visual feedback and sequence validation
- **Modifier state indicators**: clear visual cues for Ctrl/Shift active states
- Sound library panel: preview, drag/drop assignment, upload new sound
- Progress indicators: per-key/button/combo overlay and overall loading progress
- Visual DualShock 4 representation with accurate button labeling (×, ○, △, □, etc.)
- Combo list panel showing all configured combinations with edit/delete options

---

## Backend & Data Model

**Tech stack**: Single Node.js service with WebSocket server, REST API for uploads & layouts, JSON file storage, local file storage for audio files.

### Technology Stack (Hackathon Optimized)

**Frontend**:
- **Framework**: Vanilla JavaScript + Vite (or React if team is comfortable)
- **Audio**: Raw Web Audio API for sound playback
- **WebSocket**: Native WebSocket API
- **Styling**: Regular CSS with CSS Grid/Flexbox
- **Storage**: IndexedDB (via native API) for caching sounds by hash

**Backend**:
- **Runtime**: Node.js
- **Framework**: Express.js
- **WebSocket**: ws library
- **Database**: JSON files (sounds.json, layouts.json, combos.json, app-state.json)
- **File Upload**: Multer
- **Storage**: File system with hash-based deduplication

**Development**:
- **Build Tool**: Vite for frontend
- **Process Management**: Concurrently to run frontend/backend together

### Data Schema (JSON Files)

**sounds.json**:
- **sounds**: `id`, `hash`, `filename`, `mime`, `duration`, `file_path`, `uploaded_by`, `created_at`

**layouts.json**:
- **layouts**: `id`, `name`, `input_type` ('keyboard'|'gamepad'), `base_mapping` (JSON), `ctrl_mapping` (JSON), `shift_mapping` (JSON), `ctrl_shift_mapping` (JSON), `created_at`, `updated_at`

**combos.json**:
- **combos**: `id`, `layout_id`, `sequence` (JSON array), `timing_window_ms`, `sound_id`, `created_at`, `updated_at`

**app-state.json**:
- **app_state**: `current_layout_id`, `updated_at`

### Features

- **Single service architecture**: All functionality in one Node.js process
- **JSON file storage**: Simple file-based storage with atomic writes for persistence
- **Local file storage**: Audio files stored in `/uploads` directory with hash-based deduplication
- **Simple deployment**: Single Node.js process with file-based data
- REST API endpoints for uploading sounds, fetching library, creating/updating/deleting layouts and combos, fetching app state
- **Layout Management API**:
  - `GET /api/layouts` - Fetch all layouts
  - `POST /api/layouts` - Create new layout or update existing (with ID)
  - `DELETE /api/layouts/:id` - Delete layout (with active layout protection)
  - Automatic WebSocket broadcast of layout changes to all connected clients
- WebSocket messages for layout changes, new sounds, combo configurations, input press/play events
- Combo validation and timing window management

---

## Client Behavior

- **On connect**: fetch app_state → preload ALL sounds in library with progress tracking → update UI when decoded
- **When new sound added** (sound_added): start download & decode immediately, show progress
- **Keyboard capture**: 
  - `preventDefault()` on keydown/keyup events to block browser defaults
  - Focus management to ensure app receives all keyboard events
  - Special handling for system keys that cannot be captured (Alt+Tab, etc.)
- **Input events**: send input events to server (single keys/buttons, combinations, modifier states); server broadcasts play → all clients play mapped sound
- **Combo detection**: client-side combo detection with server validation and broadcast
- **Modifier handling**: track Ctrl/Shift states for dynamic layout switching
- **Validation**: Only allow sending input events if target sound is decoded
- **DualShock 4 detection**: Monitor for connected/disconnected DS4 controllers using Gamepad API
- **Caching**: IndexedDB recommended for caching sounds by hash

---

## Browser Keyboard Capture

**Modern browser support**: Yes, this is fully possible with current web APIs.

### Capabilities
- **Full key capture**: `keydown`/`keyup` events capture virtually all keys including Ctrl, Shift, Alt, function keys
- **Event prevention**: `preventDefault()` blocks browser shortcuts (Ctrl+R, Ctrl+T, Ctrl+W, etc.)
- **Focus management**: Proper focus handling ensures the app receives all keyboard input
- **Modifier tracking**: Reliable detection of Ctrl/Shift/Alt states for layout switching

### Limitations & Workarounds
- **System keys**: Some keys cannot be captured (Alt+Tab, Cmd+Tab, etc.) - this is by design for security
- **Browser shortcuts**: A few critical shortcuts may still work (Ctrl+Shift+I for dev tools)
- **Full-screen mode**: Requesting fullscreen can improve key capture reliability
- **User gesture**: Initial keyboard capture requires user interaction (click/key press)

### Implementation Strategy
- Use `document.addEventListener('keydown', handleKey)` with `preventDefault()`
- Implement focus trap to keep keyboard events within the app
- Provide clear UI indication when keyboard capture is active
- Graceful fallback for any uncapturable keys

---

## Additional Notes

- Small groups, no strict security requirements beyond basic type/size checks
- Support multiple layouts, with easy switching
- UI to show which keys/buttons/combos are playable, which are loading
- **Optional features**: optimistic local playback, shortcut key assignment, DualShock 4 vibration feedback, combo chaining (combos that trigger other combos)