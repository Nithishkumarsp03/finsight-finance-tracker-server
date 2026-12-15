const mongoose = require('mongoose');
const env = require('./env');

let memoryServer = null;
let connectPromise = null;

async function connectDB(uriOverride) {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (connectPromise) {
    return connectPromise;
  }

  connectPromise = (async () => {
    let uri = uriOverride || env.mongoUri;

    if (!uriOverride && env.useInMemoryDb) {
      const { MongoMemoryServer } = require('mongodb-memory-server');
      memoryServer = await MongoMemoryServer.create();
      uri = memoryServer.getUri();
    }

    if (
      !uriOverride &&
      env.nodeEnv === 'production' &&
      !env.useInMemoryDb &&
      (!process.env.MONGODB_URI || uri.includes('127.0.0.1') || uri.includes('localhost'))
    ) {
      const err = new Error(
        'MONGODB_URI environment variable is missing or points to localhost in production.'
      );
      err.statusCode = 503;
      err.code = 'DB_NOT_CONFIGURED';
      throw err;
    }

    try {
      await mongoose.connect(uri, {
        serverSelectionTimeoutMS: 8000,
        socketTimeoutMS: 45000,
      });
      return mongoose.connection;
    } catch (err) {
      if (!uriOverride && env.nodeEnv === 'development' && !env.useInMemoryDb) {
        const { MongoMemoryServer } = require('mongodb-memory-server');
        memoryServer = await MongoMemoryServer.create();
        uri = memoryServer.getUri();
        await mongoose.connect(uri);
        console.warn(
          '[DB] Local MongoDB unavailable; running with in-memory MongoDB for standalone dev.'
        );
        return mongoose.connection;
      }
      err.statusCode = err.statusCode || 503;
      err.code = err.code || 'DB_CONNECTION_ERROR';
      throw err;
    }
  })();

  try {
    return await connectPromise;
  } catch (err) {
    connectPromise = null;
    throw err;
  }
}

async function disconnectDB() {
  connectPromise = null;
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}

module.exports = { connectDB, disconnectDB };
