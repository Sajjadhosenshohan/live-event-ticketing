import dotenv from "dotenv";

dotenv.config({ quiet: true });

// The only file that reads process.env
const need = (key: string) => {
  const value = process.env[key];
  if (!value) throw new Error(`Missing environment variable ${key}`);
  return value;
};

export default {
  env: process.env.NODE_ENV || "development",
  port: Number(process.env.PORT || 5000),
  databaseUrl: need("DATABASE_URL"),
  redisUrl: need("REDIS_URL"),
  apiUrl: process.env.API_URL || "http://localhost:5000",
  jwtSecret: need("JWT_SECRET"),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "1d",
  webhookSecret: need("WEBHOOK_SECRET"),
  corsOrigins: (process.env.CORS_ORIGINS || "").split(",").filter(Boolean),
  holdsPerMinute: Number(process.env.HOLDS_PER_MINUTE || 10),
};
