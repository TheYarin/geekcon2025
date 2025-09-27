# TeleHelm / HumanFPV

A real-time, multi-client keyboard-to-sound instrument with QWERTY keyboard and DualShock 4 controller support, featuring key combinations and modifier-based layout switching.

## Features

- **Multi-client synchronization**: All clients share the same sound mappings and hear the same sounds in real-time
- **Dual input support**: QWERTY keyboard and DualShock 4 controller
- **Modifier layouts**: Ctrl/Shift keys switch to different sound layouts
- **Combo system**: Create and trigger multi-key/button combinations
- **Visual interfaces**: Virtual keyboard and gamepad with visual feedback
- **Sound library**: Upload and manage audio files with drag-and-drop assignment
- **Real-time communication**: WebSocket-based low-latency synchronization

## Screenshot

![TeleHelm/HumanFPV Interface](images/screenshot1.png)

## Disclaimer
This project was 100% vibe-coded during a hackathon, so it does not represent my usual coding style.

## Quick Start

1. **Install dependencies**:
   ```bash
   npm run install:all
   ```

2. **Start the development server**:
   ```bash
   npm run dev
   ```

3. **Open your browser** to `http://localhost:3000`

4. **Upload some audio files** using the "Upload Sounds" button

5. **Assign sounds to keys** by:
   - Dragging sounds from the library to keys/buttons
   - Right-clicking on keys/buttons to open assignment modal
   - Using Ctrl+click on virtual interface elements

## How to Use

### Basic Operation

1. **Select a layout** from the dropdown (keyboard or gamepad)
2. **Upload audio files** using the upload button
3. **Assign sounds** to keys by dragging from the sound library
4. **Play sounds** by pressing keys or clicking the virtual interface
5. **Use modifier keys** (Ctrl/Shift) to access different sound layouts

### Keyboard Controls

- All QWERTY keys are supported
- Ctrl and Shift keys switch between different sound layouts
- Keys with assigned sounds show visual feedback
- Right-click or Ctrl+click to assign sounds

### DualShock 4 Controller

- Connect your DualShock 4 controller via USB or Bluetooth
- Switch to "Gamepad" input method
- All buttons, D-pad, and triggers are supported
- Visual representation shows button assignments

### Combo System

1. Click in the combo sequence area to start recording
2. Press keys in sequence to build a combo
3. Set timing tolerance with the slider
4. Click "Save Combo" and assign a sound
5. Trigger combos by pressing the key sequence within the timing window

### Multi-Client Usage

- Open multiple browser windows/tabs
- All clients will see the same interface and hear the same sounds
- Only one client should provide input at a time
- Layout changes and sound assignments sync across all clients

## Project Structure

```
geekcon2025/
├── backend/                 # Node.js server
│   ├── server.js           # Main server file
│   ├── package.json        # Backend dependencies
│   ├── data/              # JSON data storage
│   └── uploads/           # Audio file storage
├── frontend/               # Vite frontend
│   ├── index.html         # Main HTML file
│   ├── main.js           # JavaScript application
│   ├── style.css         # CSS styles
│   ├── package.json      # Frontend dependencies
│   └── vite.config.js    # Vite configuration
└── package.json          # Root package file
```

## API Endpoints

### REST API

- `GET /api/app-state` - Get current application state
- `POST /api/app-state` - Update application state
- `GET /api/sounds` - Get all sounds
- `POST /api/sounds/upload` - Upload new audio file
- `GET /api/layouts` - Get all layouts
- `POST /api/layouts` - Create/update layout
- `GET /api/combos` - Get all combos
- `POST /api/combos` - Create/update combo
- `DELETE /api/combos/:id` - Delete combo

### WebSocket Messages

- `initial_data` - Initial app state and data
- `play_sound` - Trigger sound playback
- `sound_added` - New sound available
- `layout_changed` - Layout switched
- `layout_updated` - Layout mappings updated
- `combo_updated` - Combo configuration updated
- `modifier_state_changed` - Ctrl/Shift state changed

## Data Storage

The application uses JSON files for data persistence:

- `sounds.json` - Audio file metadata
- `layouts.json` - Key/button to sound mappings
- `combos.json` - Key combination configurations
- `app-state.json` - Current application state

Audio files are stored in the `backend/uploads/` directory with hash-based deduplication.

## Browser Support

- Chrome/Edge: Full support including gamepad API
- Firefox: Full support including gamepad API
- Safari: Limited gamepad support, full keyboard support
- Mobile: Touch interface for virtual controls

## Development

### Scripts

- `npm run dev` - Start both frontend and backend in development mode
- `npm run dev:backend` - Start only the backend server
- `npm run dev:frontend` - Start only the frontend development server
- `npm start` - Start production backend server
- `npm run install:all` - Install all dependencies

### Adding Features

1. Backend changes: Edit `backend/server.js`
2. Frontend changes: Edit `frontend/main.js`, `frontend/style.css`, or `frontend/index.html`
3. Data model changes: Update JSON schema in server and client code
4. New API endpoints: Add to server.js and update client WebSocket/fetch calls

## Troubleshooting

### Audio Issues

- Ensure audio files are in supported formats (MP3, WAV, OGG)
- Check browser audio permissions
- Try clicking on the page to enable audio context

### Controller Issues

- Connect DualShock 4 via USB for best compatibility
- Press the PS button to activate the controller
- Check browser gamepad API support

### Connection Issues

- Ensure both frontend (port 3000) and backend (port 3001) are running
- Check firewall settings for local development
- Try refreshing the page to reconnect WebSocket

### Performance Issues

- Large audio files may cause loading delays
- Consider using compressed audio formats
- Limit the number of simultaneous sounds

## License

GPL3 License - feel free to use this project for learning, hackathons, or personal projects!
