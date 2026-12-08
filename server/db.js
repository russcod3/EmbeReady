'use strict';

module.exports = process.env.EMBEREADY_STORAGE === 'vercel'
    ? require('./postgres/database').openPostgres()
    : require('./sqlite-db');
