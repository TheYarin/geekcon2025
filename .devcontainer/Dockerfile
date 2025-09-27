# Optional Dockerfile for additional customization
# This extends the base Node.js devcontainer image with project-specific tools

FROM mcr.microsoft.com/devcontainers/javascript-node:1-20-bullseye

# Install additional system packages if needed
RUN apt-get update && export DEBIAN_FRONTEND=noninteractive \
    && apt-get -y install --no-install-recommends \
        curl \
        wget \
        git \
        vim \
        htop \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

# Set up global npm packages directory
RUN mkdir -p /home/node/.npm-global \
    && chown -R node:node /home/node/.npm-global

# Switch to node user
USER node

# Configure npm to use global directory
RUN npm config set prefix '/home/node/.npm-global'

# Pre-install common development tools globally
RUN npm install -g \
    concurrently \
    vite \
    nodemon \
    eslint \
    prettier

# Set working directory
WORKDIR /workspace

# Copy package files if they exist (optional, for faster rebuilds)
# COPY package*.json ./
# RUN npm ci

# Expose common development ports
EXPOSE 3000 3001 8080

# Default command
CMD ["bash"]
