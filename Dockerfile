# Use the official Node 24 image for a small, fast build
FROM node:24-alpine

# Set the working directory inside the container
WORKDIR /usr/src/app

# Install wireguard-tools so the 'wg' command is available
# for the /stats endpoint.
RUN apk add --no-cache wireguard-tools

# Copy package.json and package-lock.json first
# This caches the 'npm install' layer if no dependencies change
COPY package*.json ./

# Install dependencies
# We also add 'wireguard-tools' inside this container
# so it has the 'wg' command for the /stats endpoint
RUN apk add --no-cache wireguard-tools
RUN npm install --omit=dev

# Copy the rest of your application code
COPY . .

# Expose the port your app will run on
EXPOSE 3000

# The command to start your application
CMD [ "node", "index.js" ]