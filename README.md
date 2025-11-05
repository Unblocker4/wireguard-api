# WireGuard API Agent

A Docker-based WireGuard VPN management API that allows you to programmatically add and remove VPN peers. This system uses two containers: a WireGuard server container and an API agent container that share the WireGuard configuration file.

## 🏗️ Architecture

This system consists of two Docker containers:

1. **WireGuard Server** (`linuxserver/wireguard`): The actual VPN server that handles client connections
2. **API Agent** (`wireguard-api`): A REST API that manages the WireGuard configuration file

Both containers share a Docker volume (`wg_config`) containing the `wg0.conf` file. When the API agent modifies this file, the WireGuard container automatically reloads the configuration.

```
┌─────────────────────────────────────────────────────────┐
│                    Docker Host                          │
│                                                         │
│  ┌──────────────────┐         ┌──────────────────┐     │
│  │  WireGuard       │         │  API Agent       │     │
│  │  Container       │◄────────┤  Container       │     │
│  │                  │         │                  │     │
│  │  - VPN Server    │         │  - REST API      │     │
│  │  - Port 51820/UDP│         │  - Port 3000/TCP │     │
│  └────────┬─────────┘         └────────┬─────────┘     │
│           │                             │               │
│           └──────────┬──────────────────┘               │
│                      │                                   │
│                      ▼                                   │
│              ┌──────────────┐                           │
│              │ wg_config    │                           │
│              │ (volume)     │                           │
│              │              │                           │
│              │ wg0.conf     │                           │
│              └──────────────┘                           │
└─────────────────────────────────────────────────────────┘
```

## 📋 Prerequisites

- Docker and Docker Compose installed
- A Linux host (macOS/Windows may have limitations with kernel modules)
- Root or sudo access to run containers with `NET_ADMIN` and `SYS_MODULE` capabilities
- A public IP address or a way to reach your server from the internet

## 🚀 Quick Start

### 1. Clone the Repository

```bash
git clone <repository-url>
cd wireguard-api
```

### 2. Create Environment File

Copy the example environment file and fill in your values:

```bash
cp env.example .env
```

### 3. Configure Your Environment

Edit `.env` with your specific values:

```bash
nano .env  # or use your preferred editor
```

**Required Configuration:**

- `TZ`: Your timezone (e.g., `America/New_York`, `Europe/London`)
- `WG_PUBLIC_IP`: Your server's public IP address
- `WG_PUBLIC_PORT`: The UDP port for WireGuard (typically `51820`)
- `WG_SUBNET`: Internal subnet for VPN clients (e.g., `10.10.1.0/24`)
- `WG_PUBLIC_API_PORT`: External port for the API (e.g., `3000`)
- `API_SECRET_KEY`: A strong random secret key (generate with `openssl rand -hex 32`)

**Example `.env` file:**

```env
TZ=America/New_York
WG_PUBLIC_IP=203.0.113.1
WG_PUBLIC_PORT=51820
WG_SUBNET=10.10.1.0/24
WG_PUBLIC_API_PORT=3000
API_SECRET_KEY=abc123def456ghi789jkl012mno345pqr678stu901vwx234yz
LOG_ENABLED=false
```

### 4. Get Your User/Group IDs

The WireGuard container needs to know your user and group IDs to set proper file permissions. Find them with:

```bash
id $USER
```

Look for `uid=XXX` and `gid=XXX`. Update `docker-compose.yml` with these values:

```yaml
environment:
  - PUID=XXX  # Your user ID
  - PGID=XXX  # Your group ID
```

### 5. Build and Start Containers

Build the API agent image:

```bash
docker-compose build api
```

Start both containers:

```bash
docker-compose up -d
```

### 6. Check Logs

Verify everything is running:

```bash
# Check WireGuard container
docker-compose logs wireguard

# Check API agent container
docker-compose logs api
```

## 📡 API Endpoints

All endpoints require authentication via the `x-api-key` header with your `API_SECRET_KEY`.

### Add a Peer

Add a new VPN client to the WireGuard configuration.

**Request:**
```bash
curl -X POST http://your-server:3000/add-peer \
  -H "Content-Type: application/json" \
  -H "x-api-key: your-api-secret-key" \
  -d '{
    "publicKey": "client-public-key-here",
    "vpnIp": "10.10.1.5"
  }'
```

**Response:**
```json
{
  "message": "Peer added successfully"
}
```

**Parameters:**
- `publicKey` (required): The WireGuard public key of the client
- `vpnIp` (required): The IP address to assign to this client within `WG_SUBNET`

### Remove a Peer

Remove a VPN client from the WireGuard configuration.

**Request:**
```bash
curl -X POST http://your-server:3000/remove-peer \
  -H "Content-Type: application/json" \
  -H "x-api-key: your-api-secret-key" \
  -d '{
    "publicKey": "client-public-key-here"
  }'
```

**Response:**
```json
{
  "message": "Peer removed successfully"
}
```

**Parameters:**
- `publicKey` (required): The WireGuard public key of the client to remove

### Get Statistics

Get the number of active and total peers connected to the VPN.

**Request:**
```bash
curl -X GET http://your-server:3000/stats -H "x-api-key: your-api-secret-key"
```

**Response:**
```json
{
  "active_users": 5,
  "total_peers": 10
}
```

**Notes:**
- `active_users`: Number of peers with a handshake in the last 3 minutes
- `total_peers`: Total number of peers in the configuration

## 🔒 Security Considerations

1. **API Secret Key**: 
   - Generate a strong random key: `openssl rand -hex 32`
   - Never commit your `.env` file to version control
   - Rotate keys periodically

2. **Firewall**:
   - Only expose necessary ports (`WG_PUBLIC_PORT` and `WG_PUBLIC_API_PORT`)
   - Consider restricting API access to specific IPs if possible
   - Use a reverse proxy (nginx/traefik) with TLS for production

3. **Network Security**:
   - The API runs on the same network as WireGuard
   - The API is not exposed to the internet by default (check `docker-compose.yml`)

## 🐛 Troubleshooting

### Container won't start

**Check capabilities:**
```bash
# Ensure you're running with proper privileges
docker-compose ps
docker-compose logs wireguard
```

**Check file permissions:**
```bash
# Verify PUID/PGID in docker-compose.yml match your user
id $USER
```

### API returns 401 Unauthorized

- Verify your `API_SECRET_KEY` matches in `.env` and your request headers
- Check the API logs: `docker-compose logs api`
- Enable `LOG_ENABLED=true` to see authentication attempts

### WireGuard config not updating

- Check if the WireGuard container is running: `docker-compose ps`
- View WireGuard logs: `docker-compose logs wireguard`
- Verify the shared volume: `docker volume inspect wireguard-api_wg_config`

### Can't connect from clients

- Verify `WG_PUBLIC_IP` is correct and reachable
- Check firewall rules: `ufw status` or `iptables -L`
- Ensure `WG_PUBLIC_PORT` is open: `nc -u -v your-server WG_PUBLIC_PORT`
- Check WireGuard logs for connection attempts

### API not accessible

- Verify `WG_PUBLIC_API_PORT` is exposed and not blocked by firewall
- Check if the API container is running: `docker-compose ps api`
- Test locally: `curl http://localhost:WG_PUBLIC_API_PORT/stats -H "x-api-key: ..."`

## 📁 Project Structure

```
wireguard-api/
├── docker-compose.yml    # Container orchestration
├── Dockerfile            # API agent image definition
├── env.example           # Environment variables template
├── index.js              # API server code
├── package.json          # Node.js dependencies
└── README.md            # This file
```

## 🔧 Configuration Reference

### Environment Variables

| Variable | Description | Required | Default |
|----------|-------------|----------|---------|
| `TZ` | Timezone | Yes | - |
| `WG_PUBLIC_IP` | Server's public IP | Yes | - |
| `WG_PUBLIC_PORT` | WireGuard UDP port | Yes | - |
| `WG_SUBNET` | VPN client subnet | Yes | - |
| `WG_PUBLIC_API_PORT` | External API port | Yes | - |
| `API_SECRET_KEY` | API authentication key | Yes | - |
| `LOG_ENABLED` | Enable detailed logging | No | `false` |

### Docker Compose Services

- **wireguard**: WireGuard VPN server container
- **api**: REST API agent container (shares network with wireguard)

### Volumes

- **wg_config**: Shared volume containing `wg0.conf` configuration file

## 🛠️ Development

### Building the API Image

```bash
docker-compose build api
```

### Rebuilding After Changes

```bash
docker-compose build --no-cache api
docker-compose up -d
```

### Viewing Real-time Logs

```bash
# All containers
docker-compose logs -f

# Specific container
docker-compose logs -f api
docker-compose logs -f wireguard
```

## 🔁 Continuous Integration

The GitHub Actions workflow in `.github/workflows/docker-publish.yml` builds the Docker image and pushes it to Docker Hub whenever you push to `main` or create a tag. To enable it:

1. In your GitHub repository, go to **Settings → Secrets and variables → Actions → New repository secret** and add:
   - `DOCKERHUB_USERNAME`: your Docker Hub username
   - `DOCKERHUB_TOKEN`: a Docker Hub access token or password (tokens are recommended)
   - `DOCKERHUB_REPOSITORY`: the image name, e.g. `ghissari/wireguard-api`
2. Confirm the repository name matches what you use in `docker-compose.yml` so your deployments pull the published image.
3. Push to `main` or create a tag. The workflow builds the image, pushes a commit-specific tag (`<repo>:<short-sha>`), updates the `latest` tag, and if the ref is a tag it also pushes `<repo>:<tag-name>`.

You can run the workflow manually from **Actions → Build and Push Docker Image → Run workflow** if you want to kick off a build on demand.

## 📝 License

This project is licensed under the MIT License. See `LICENSE` for the full text.

## 🤝 Contributing

### For Contributors

- Fork the repository (or create a feature branch if you have push access).
- Make your changes and add/update tests when behaviour changes.
- Run `docker build` or the docker-compose environment to verify everything works.
- Open a pull request targeting `main` with a clear summary, testing notes, and any follow-up tasks.
- **All pull requests require maintainer approval before merging** - see branch protection settings below.

### Restricting the Main Branch

**By default, anyone with write access can push directly to `main`.** To restrict this and require pull requests from others while allowing only yourself to push directly:

1. Go to **Settings → Branches → Branch protection rules → Add rule**
2. In **Branch name pattern**, enter: `main`
3. Enable these settings:
   - ✅ **Require a pull request before merging**
     - Required approvals: **1** (you)
     - Dismiss stale pull request approvals when new commits are pushed: ✅ (recommended)
   - ✅ **Restrict pushes that create files larger than 100 MB**
   - ✅ **Do not allow bypassing the above settings** - **UNCHECK THIS** ⚠️ (Important!)
4. Scroll down to **Allow specified actors to bypass required pull requests** and click **Add**:
   - Add your own GitHub username (or organization)
   - This lets you push directly to `main` while others must use pull requests
5. Click **Create** to save the rule

**Result:**
- ✅ **You** can push directly to `main` (because you're added as a bypass actor)
- ❌ **Everyone else** (including other contributors, forks, etc.) must open pull requests
- ✅ **All pull requests require your approval** before merging
- ✅ Your direct pushes still trigger the Docker build workflow

**Alternative:** If you want to require pull requests for yourself too, keep the bypass setting checked. This enforces PRs for everyone, including you.

## 📞 Support

For questions, feature requests, or bug reports, open an issue in this repository.

