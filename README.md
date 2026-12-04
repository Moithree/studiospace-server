# StudioSpace Server API

Backend Express and MongoDB API for StudioSpace.

## Setup
1. Copy .env.example to .env and fill in environment variables.
2. Install dependencies with npm install.
3. Run the server with node index.js.
## API Endpoints
- GET / : Server health check
- Studios CRUD endpoints
- Bookings creation with overlap validation and status updates

## Environment Variables
- PORT: Server port (default 5000)
- MONGODB_URI: MongoDB connection string
- JWT_SECRET: Secret key for JWT signing
- CLIENT_URL: Allowed frontend origin for CORS

## Deployment Notes
Set all required environment variables in your hosting dashboard before starting the server.
