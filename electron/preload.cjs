'use strict';

const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('lootopiaDesktop', {
  isDesktop: true,
  platform: process.platform,
});
