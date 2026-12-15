const crypto = require('crypto');
const env = require('../config/env');
const { AppError } = require('../utils/errors');

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function getSigningKey(secretKey, dateStamp, region, service) {
  const kDate = hmac(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  return hmac(kService, 'aws4_request');
}

function encodeS3Key(key) {
  return String(key)
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function formatAmzDate(date = new Date()) {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

function buildSigV4Headers({
  method,
  host,
  canonicalUri,
  region,
  accessKeyId,
  secretAccessKey,
  bodyBuffer = Buffer.alloc(0),
  contentType = '',
  now = new Date(),
}) {
  const { amzDate, dateStamp } = formatAmzDate(now);
  const payloadHash = sha256Hex(bodyBuffer);

  const canonicalHeadersList = [
    `host:${host}`,
    `x-amz-content-sha256:${payloadHash}`,
    `x-amz-date:${amzDate}`,
  ];
  const signedHeaderNames = ['host', 'x-amz-content-sha256', 'x-amz-date'];

  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUri,
    '',
    canonicalHeadersList.join('\n') + '\n',
    signedHeaderNames.join(';'),
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = getSigningKey(secretAccessKey, dateStamp, region, 's3');
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  const headers = {
    Host: host,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaderNames.join(
      ';'
    )}, Signature=${signature}`,
  };

  if (contentType) {
    headers['Content-Type'] = contentType;
  }

  return headers;
}

function requireB2Config() {
  const {
    b2BucketName,
    b2ApplicationKeyId,
    b2ApplicationKeySecret,
    b2S3Endpoint,
    b2Region,
  } = env;

  if (!b2BucketName || !b2ApplicationKeyId || !b2ApplicationKeySecret || !b2S3Endpoint) {
    throw new AppError(
      'Backblaze B2 object storage is not configured on this server.',
      500,
      'B2_NOT_CONFIGURED'
    );
  }

  const endpointUrl = new URL(b2S3Endpoint);
  return {
    bucket: b2BucketName,
    accessKeyId: b2ApplicationKeyId,
    secretAccessKey: b2ApplicationKeySecret,
    endpoint: b2S3Endpoint.replace(/\/+$/, ''),
    host: endpointUrl.host,
    region: b2Region || 'eu-central-003',
  };
}

async function uploadObject({ key, bodyBuffer, contentType = 'application/octet-stream' }) {
  const cfg = requireB2Config();
  const encodedKey = encodeS3Key(key);
  const canonicalUri = `/${cfg.bucket}/${encodedKey}`;
  const url = `${cfg.endpoint}${canonicalUri}`;

  const headers = buildSigV4Headers({
    method: 'PUT',
    host: cfg.host,
    canonicalUri,
    region: cfg.region,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    bodyBuffer,
    contentType,
  });

  const res = await fetch(url, {
    method: 'PUT',
    headers,
    body: bodyBuffer,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new AppError(
      `Backblaze B2 upload failed (${res.status}): ${errText || res.statusText}`,
      502,
      'B2_UPLOAD_FAILED'
    );
  }

  return {
    bucket: cfg.bucket,
    key,
    sizeBytes: bodyBuffer.length,
    etag: (res.headers.get('etag') || '').replace(/"/g, ''),
  };
}

async function getObject({ key }) {
  const cfg = requireB2Config();
  const encodedKey = encodeS3Key(key);
  const canonicalUri = `/${cfg.bucket}/${encodedKey}`;
  const url = `${cfg.endpoint}${canonicalUri}`;

  const headers = buildSigV4Headers({
    method: 'GET',
    host: cfg.host,
    canonicalUri,
    region: cfg.region,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
  });

  const res = await fetch(url, { method: 'GET', headers });
  if (!res.ok) {
    throw new AppError(
      `Failed to retrieve bill from Backblaze B2 (${res.status})`,
      res.status === 404 ? 404 : 502,
      'B2_DOWNLOAD_FAILED'
    );
  }

  const arrayBuffer = await res.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    contentType: res.headers.get('content-type') || 'application/octet-stream',
  };
}

async function deleteObject({ key }) {
  const cfg = requireB2Config();
  const encodedKey = encodeS3Key(key);
  const canonicalUri = `/${cfg.bucket}/${encodedKey}`;
  const url = `${cfg.endpoint}${canonicalUri}`;

  const headers = buildSigV4Headers({
    method: 'DELETE',
    host: cfg.host,
    canonicalUri,
    region: cfg.region,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
  });

  const res = await fetch(url, { method: 'DELETE', headers });
  if (!res.ok && res.status !== 404 && res.status !== 204) {
    throw new AppError(`Failed to delete bill object (${res.status})`, 502, 'B2_DELETE_FAILED');
  }
  return { deleted: true };
}

module.exports = {
  buildSigV4Headers,
  uploadObject,
  getObject,
  deleteObject,
};
