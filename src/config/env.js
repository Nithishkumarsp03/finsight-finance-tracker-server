const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const env = {
  port: Number(process.env.PORT) || 5050,
  nodeEnv: process.env.NODE_ENV || 'development',
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/finsight',
  useInMemoryDb: process.env.USE_IN_MEMORY_DB === 'true',
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET ||
    'dev_access_secret_change_in_production_min_32_chars',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET ||
    'dev_refresh_secret_change_in_production_min_32_chars',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  tokenEncryptionKey:
    process.env.TOKEN_ENCRYPTION_KEY ||
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:3000',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  googleRedirectUri:
    process.env.GOOGLE_REDIRECT_URI ||
    'http://localhost:5050/api/v1/imports/gmail/callback',
  b2BucketName: process.env.B2_BUCKET_NAME || '',
  b2BucketId: process.env.B2_BUCKET_ID || '',
  b2ApplicationKeyId: process.env.B2_APPLICATION_KEY_ID || '',
  b2ApplicationKeySecret: process.env.B2_APPLICATION_KEY_SECRET || '',
  b2S3Endpoint: process.env.B2_S3_ENDPOINT || '',
  b2Region: process.env.B2_REGION || 'eu-central-003',
};

module.exports = env;
