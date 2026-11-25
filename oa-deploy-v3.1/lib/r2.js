'use strict';
/**
 * Cloudflare R2（S3 兼容）文件存储。
 * 未配置 R2_* 环境变量时自动退回本地 data/files，本地开发无需安装云端 SDK。
 * R2_PUBLIC_BASE_URL 为可选的公开访问前缀；不配置时下载仍走服务端鉴权代理。
 */
require('./env');
const accountId = process.env.R2_ACCOUNT_ID || '';
const accessKeyId = process.env.R2_ACCESS_KEY_ID || '';
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY || '';
const bucket = process.env.R2_BUCKET || '';
const endpoint = process.env.R2_ENDPOINT || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');
const region = process.env.R2_REGION || 'auto';
const publicBase = String(process.env.R2_PUBLIC_BASE_URL || '').replace(/\/+$/, '');

function enabled() {
  return !!(accessKeyId && secretAccessKey && bucket && endpoint);
}
let sdk = null;
let client = null;
function sdkLib() {
  if (!sdk) sdk = require('@aws-sdk/client-s3');
  return sdk;
}
function getClient() {
  if (!enabled()) return null;
  if (!client) {
    const { S3Client } = sdkLib();
    client = new S3Client({
      region,
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    });
  }
  return client;
}

function objectKey(file) {
  return file.r2Key || `files/${file.id}.${file.ext || 'bin'}`;
}

/** 仅当配置了公开域名时返回可访问 URL；私有桶下载仍走服务端鉴权代理。 */
function publicUrl(file) {
  if (!publicBase) return null;
  return `${publicBase}/${String(objectKey(file)).replace(/^\/+/, '')}`;
}

async function putFile(file, buffer, contentType) {
  const c = getClient();
  if (!c) throw new Error('R2 未配置');
  const { PutObjectCommand } = sdkLib();
  await c.send(new PutObjectCommand({
    Bucket: bucket,
    Key: objectKey(file),
    Body: buffer,
    ContentType: contentType || 'application/octet-stream',
  }));
}

async function getFile(file) {
  const c = getClient();
  if (!c) throw new Error('R2 未配置');
  const { GetObjectCommand } = sdkLib();
  const r = await c.send(new GetObjectCommand({
    Bucket: bucket,
    Key: objectKey(file),
  }));
  return { stream: r.Body, contentType: r.ContentType || 'application/octet-stream', contentLength: r.ContentLength };
}

async function deleteFile(file) {
  const c = getClient();
  if (!c) return;
  const { DeleteObjectCommand } = sdkLib();
  await c.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey(file) }));
}

function status() {
  return {
    enabled: enabled(),
    bucket: bucket || null,
    endpoint: endpoint || null,
    publicBase: publicBase || null,
    region,
  };
}

module.exports = { enabled, putFile, getFile, deleteFile, objectKey, publicUrl, status };
