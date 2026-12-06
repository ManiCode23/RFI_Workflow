import { createApp } from './app.js';
import { env } from './config/env.js';

const app = createApp();

app.listen(env.port, () => {
  console.log(`RFI Workflow API listening on http://localhost:${env.port} (authMode=jwt)`);
});
