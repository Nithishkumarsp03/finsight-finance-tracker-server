const app = require('./app');
const env = require('./config/env');
const { connectDB } = require('./config/db');

async function startServer() {
  try {
    await connectDB();
    app.listen(env.port, () => {
      console.log(`FinSight API running on http://localhost:${env.port}/api/v1`);
    });
  } catch (err) {
    console.error('Failed to start FinSight server:', err.message);
    process.exit(1);
  }
}

startServer();
