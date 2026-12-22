export const config = {
  port: Number(process.env.PORT || 3001),
  databaseUrl: process.env.DATABASE_URL || 'postgres://htm:htm@localhost:5432/htm',
  // Base URL guests reach the app on; used to build the QR link per table.
  publicUrl: process.env.PUBLIC_URL || 'http://localhost:5173',
};
