import express from 'express';
import 'dotenv/config'; // Loads .env variables
import fs from 'fs/promises';
import { exec } from 'child_process';

// --- 1. Initial Setup ---

const app = express();
app.use(express.json()); // Middleware to parse JSON request bodies

const {
  PORT = 3000,
  API_SECRET_KEY,
  WG_CONFIG_PATH,
  LOG_ENABLED = 'false'
} = process.env;

// Critical check
if (!API_SECRET_KEY || !WG_CONFIG_PATH) {
  console.error('[FATAL] API_SECRET_KEY and WG_CONFIG_PATH must be set.');
  process.exit(1);
}

// --- 2. Logging Utility ---

const isLoggingEnabled = LOG_ENABLED.toLowerCase() === 'true';

const logger = {
  info: (message, data = null) => {
    if (isLoggingEnabled) {
      console.log(`[LOG] ${message}`, data ? JSON.stringify(data, null, 2) : '');
    }
  },
  error: (message, data = null) => {
    if (isLoggingEnabled) {
      console.error(`[LOG ERROR] ${message}`, data ? JSON.stringify(data, null, 2) : '');
    }
  },
  endpoint: (method, path, req) => {
    if (isLoggingEnabled) {
      console.log(`[ENDPOINT] ${method} ${path}`);
      console.log(`[AUTH HEADER] x-api-key: ${req.headers['x-api-key'] ? '***' + req.headers['x-api-key'].slice(-4) : 'NOT PROVIDED'}`);
      console.log(`[REQUEST HEADERS]`, JSON.stringify(req.headers, null, 2));
      console.log(`[REQUEST BODY]`, JSON.stringify(req.body, null, 2));
    }
  }
};

if (isLoggingEnabled) {
  console.log('[LOG] Detailed logging is ENABLED');
} else {
  console.log('[LOG] Detailed logging is DISABLED');
}


// --- 3. Security Middleware ---

// This function checks for the secret key on *every* request
const authenticate = (req, res, next) => {
  const authHeader = req.headers['x-api-key'];
  
  // Log authentication attempt
  logger.info(`Authentication attempt for ${req.method} ${req.path}`, {
    authHeader: authHeader ? authHeader : 'NOT PROVIDED',
    expectedKey: API_SECRET_KEY,
    userAgent: req.headers['user-agent'],
    ip: req.ip || req.connection.remoteAddress
  });
  
  if (authHeader && authHeader === API_SECRET_KEY) {
    logger.info('Authentication successful');
    next(); // Key is valid, proceed
  } else {
    logger.error('Authentication failed', {
      providedKey: authHeader ? authHeader : 'NOT PROVIDED',
      expectedKey: API_SECRET_KEY,
    });
    res.status(401).json({ error: 'Unauthorized' });
  }
};

// Apply security to all routes
app.use(authenticate);

// --- 4. API Endpoints ---

/**
 * [POST] /add-peer
 * Adds a new [Peer] block to the wg0.conf file.
 * The linuxserver/wireguard container will auto-reload the config.
 * Body: { "publicKey": "...", "vpnIp": "10.10.1.5" }
 */
app.post('/add-peer', async (req, res) => {
  logger.endpoint('POST', '/add-peer', req);
  
  const { publicKey, vpnIp } = req.body;

  if (!publicKey || !vpnIp) {
    logger.error('Missing required fields in add-peer request', { publicKey: !!publicKey, vpnIp: !!vpnIp });
    return res.status(400).json({ error: 'publicKey and vpnIp are required' });
  }

  // Format the [Peer] block
  const peerConfig = `
[Peer]
PublicKey = ${publicKey}
AllowedIPs = ${vpnIp}/32
`;

  try {
    logger.info('Reading WireGuard config file', { path: WG_CONFIG_PATH });
    const data = await fs.readFile(WG_CONFIG_PATH, 'utf8');
    
    // Prevent adding the same key twice
    if (data.includes(`PublicKey = ${publicKey}`)) {
      logger.error('Attempted to add duplicate peer', { publicKey: publicKey.slice(0, 8) + '...' });
      return res.status(409).json({ message: 'Peer already exists' });
    }

    // Append the new peer to the file
    logger.info('Adding new peer to config', { publicKey: publicKey.slice(0, 8) + '...', vpnIp });
    await fs.appendFile(WG_CONFIG_PATH, peerConfig);
    console.log(`[INFO] Added peer: ${publicKey}`);
    logger.info('Peer added successfully', { publicKey: publicKey.slice(0, 8) + '...', vpnIp });
    res.status(201).json({ message: 'Peer added successfully' });
  } catch (error) {
    logger.error('Failed to add peer', { error: error.message, publicKey: publicKey.slice(0, 8) + '...', vpnIp });
    console.error(`[ERROR] Failed to add peer: ${error.message}`);
    res.status(500).json({ error: 'Failed to write to config file' });
  }
});

/**
 * [POST] /remove-peer
 * Removes a [Peer] block from the wg0.conf file.
 * Body: { "publicKey": "..." }
 */
app.post('/remove-peer', async (req, res) => {
  logger.endpoint('POST', '/remove-peer', req);
  
  const { publicKey } = req.body;

  if (!publicKey) {
    logger.error('Missing publicKey in remove-peer request');
    return res.status(400).json({ error: 'publicKey is required' });
  }

  try {
    logger.info('Reading WireGuard config file for peer removal', { path: WG_CONFIG_PATH });
    const data = await fs.readFile(WG_CONFIG_PATH, 'utf8');
    
    if (!data.includes(`PublicKey = ${publicKey}`)) {
      logger.error('Attempted to remove non-existent peer', { publicKey: publicKey.slice(0, 8) + '...' });
      return res.status(404).json({ message: 'Peer not found' });
    }

    logger.info('Removing peer from config', { publicKey: publicKey.slice(0, 8) + '...' });
    
    // This is a safe way to remove the peer block.
    // 1. Split the file by [Peer] sections.
    const parts = data.split('\n[Peer]\n');
    const interfaceConfig = parts[0];

    // 2. Filter out the peer we want to remove
    const peers = parts.slice(1);
    const remainingPeers = peers.filter(peer => !peer.includes(`PublicKey = ${publicKey}`));

    // 3. Reconstruct the file
    const newConfig = interfaceConfig + '\n' + remainingPeers.map(peer => `[Peer]\n${peer}`).join('\n');

    // 4. Write the new file
    await fs.writeFile(WG_CONFIG_PATH, newConfig.trim());
    
    console.log(`[INFO] Removed peer: ${publicKey}`);
    logger.info('Peer removed successfully', { publicKey: publicKey.slice(0, 8) + '...' });
    res.status(200).json({ message: 'Peer removed successfully' });
  } catch (error) {
    logger.error('Failed to remove peer', { error: error.message, publicKey: publicKey.slice(0, 8) + '...' });
    console.error(`[ERROR] Failed to remove peer: ${error.message}`);
    res.status(500).json({ error: 'Failed to write to config file' });
  }
});

/**
 * [GET] /stats
 * Gets the active and total user count from this instance.
 * Uses 'wg show dump' for machine-readable output.
 */
app.get('/stats', (req, res) => {
  logger.endpoint('GET', '/stats', req);
  
  // The 'wg' command is available because we added 'wireguard-tools' in the Dockerfile
  logger.info('Executing wg show wg0 dump command');
  exec('wg show wg0 dump', (error, stdout, stderr) => {
    if (error) {
      logger.error('wg dump command failed', { error: error.message, stderr });
      console.error(`[ERROR] wg dump error: ${error.message}`);
      return res.status(500).json({ error: 'Failed to get wg stats', details: stderr });
    }

    const lines = stdout.trim().split('\n');
    // The first line is the interface, skip it
    const peerLines = lines.slice(1);
    
    const totalPeers = peerLines.length;
    let activePeers = 0;
    const threeMinutesAgo = Math.floor(Date.now() / 1000) - 180; // 3 minutes

    logger.info('Processing peer statistics', { totalPeers, threeMinutesAgo });

    peerLines.forEach(line => {
      const parts = line.split('\t');
      const lastHandshake = parseInt(parts[4], 10); // Index 4 is latest_handshake
      
      if (lastHandshake > threeMinutesAgo) {
        activePeers++;
      }
    });
    
    const stats = {
      active_users: activePeers,
      total_peers: totalPeers,
    };
    
    logger.info('Stats calculated successfully', stats);
    res.json(stats);
  });
});

// --- 5. Start Server ---

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[INFO] WireGuard Agent API listening on http://0.0.0.0:${PORT}`);
});