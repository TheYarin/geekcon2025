# DevContainer Setup for GeekCon 2025 Project

This project includes a complete DevContainer configuration for the **Real-time Multi-client Keyboard-to-Sound Instrument**.

## What's Included

### Technology Stack
- **Node.js 20** (LTS)
- **npm** with global packages pre-installed:
  - `vite` - Frontend build tool
  - `concurrently` - Run multiple processes
  - `nodemon` - Auto-restart development server
  - `eslint` - Code linting
  - `prettier` - Code formatting

### Development Tools
- **VS Code Extensions**:
  - JSON support
  - Prettier formatting
  - TypeScript support
  - Path IntelliSense
  - ESLint integration
- **Port Forwarding**: 3000 (frontend), 3001 (backend), 8080 (alternative)
- **Custom Aliases**: Quick commands for development workflow

## Quick Start

1. **Open in DevContainer**:
   - Open project in VS Code
   - Press `Ctrl+Shift+P` (or `Cmd+Shift+P` on Mac)
   - Select "Dev Containers: Reopen in Container"

2. **Verify Setup**:
   ```bash
   node --version  # Should show v20.x.x
   npm --version   # Should show latest npm
   vite --version  # Should show vite version
   ```

3. **Development Commands**:
   ```bash
   # Quick aliases available:
   dev      # Run development server
   build    # Build for production  
   full     # Run both frontend and backend concurrently
   
   # Git shortcuts:
   gs       # git status
   ga       # git add
   gc       # git commit
   gp       # git push
   ```

## Project Structure (Expected)
```
geekcon2025/
├── frontend/          # Vite + Vanilla JS frontend
│   ├── package.json
│   ├── vite.config.js
│   └── src/
├── backend/           # Node.js + Express backend  
│   ├── package.json
│   ├── server.js
│   └── uploads/       # Audio files storage
├── shared/            # Shared utilities/types
└── .devcontainer/     # DevContainer configuration
```

## Technology Requirements Met

✅ **Frontend**: Vanilla JavaScript + Vite  
✅ **Backend**: Node.js + Express.js  
✅ **WebSocket**: ws library support  
✅ **File Upload**: Multer support  
✅ **Development**: Concurrently for running both servers  
✅ **Audio**: Web Audio API (browser-native)  
✅ **Storage**: File system + JSON files  

## Port Configuration

The devcontainer automatically forwards these ports:
- **3000**: Frontend development server (Vite)
- **3001**: Backend API server (Express + WebSocket)  
- **8080**: Alternative development port

No additional Docker Compose setup needed - VS Code handles port forwarding automatically!

## Environment Features

- **Auto-formatting** on save with Prettier
- **Fast package installs** with npm caching
- **Git integration** with GitHub CLI
- **Custom bash aliases** for faster development
- **Automatic port forwarding** for web development

## Next Steps

After the DevContainer is running:

1. **Initialize Frontend**:
   ```bash
   mkdir frontend && cd frontend
   npm init -y
   npm install vite
   # Set up Vite configuration
   ```

2. **Initialize Backend**:
   ```bash
   mkdir backend && cd backend
   npm init -y
   npm install express ws multer
   # Set up Express server with WebSocket
   ```

3. **Configure Concurrently**:
   ```bash
   # In root package.json, add scripts for running both servers
   npm install concurrently --save-dev
   ```

The DevContainer provides everything needed to start building the keyboard-to-sound instrument according to the project specifications!
