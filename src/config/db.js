const mongoose = require('mongoose');
const env = require('./env');

let memoryServer = null;

async function connectDB(uriOverride) {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  let uri = uriOverride || env.mongoUri;

  if (!uriOverride && env.useInMemoryDb) {
    const { MongoMemoryServer } = require('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri();
  }

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000,
    });
    return mongoose.connection;
  } catch (err) {
    if (!uriOverride && env.nodeEnv === 'development' && !env.useInMemoryDb) {
      // Fallback to in-memory MongoDB in standalone dev if local mongod is unavailable
      const { MongoMemoryServer } = require('mongodb-memory-server');
      memoryServer = await MongoMemoryServer.create();
      uri = memoryServer.getUri();
      await mongoose.connect(uri);
      console.warn(
        '[DB] Local MongoDB unavailable; running with in-memory MongoDB for standalone dev.'
      );
      return mongoose.connection;
    }
    throw err;
  }
}

async function disconnectDB() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}

module.exports = { connectDB, disconnectDB };
