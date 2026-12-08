'use strict';

const app = require('../app');
const ai = require('./ai');
const port = parseInt(process.env.PORT || '3000', 10);

const server = app.listen(port, () => {
    console.log(`EmbeReady is running at http://localhost:${server.address().port}`);
    if (ai.configured()) console.log(`[AI] Model: ${ai.modelName()}`);
    else console.log('[AI] Disabled');
});

module.exports = server;
