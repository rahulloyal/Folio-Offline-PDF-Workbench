const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('folioDesktop', {
  platform: process.platform,
  version: '2.1.0',
  isElectron: true,
  consumePendingLaunch: () => ipcRenderer.invoke('folio:consumePendingLaunch'),
  getDeviceId: () => ipcRenderer.invoke('folio:getDeviceId'),
  readQuotaLedger: () => ipcRenderer.invoke('folio:readQuotaLedger'),
  writeQuotaLedger: (payloadJson) =>
    ipcRenderer.invoke('folio:writeQuotaLedger', payloadJson),
  quitApp: () => ipcRenderer.invoke('folio:quitApp'),
  toggleFullscreen: () => ipcRenderer.invoke('folio:toggleFullscreen'),
  isFullscreen: () => ipcRenderer.invoke('folio:isFullscreen'),
  setWindowTheme: (mode) => ipcRenderer.invoke('folio:setWindowTheme', mode),
  checkDefaultPdfApp: () => ipcRenderer.invoke('folio:checkDefaultPdfApp'),
  setDefaultPdfApp: () => ipcRenderer.invoke('folio:setDefaultPdfApp'),
  openExternal: (url) => ipcRenderer.invoke('folio:openExternal', url),
  sendResendEmail: (apiKey, payloadJson) =>
    ipcRenderer.invoke('folio:sendResendEmail', apiKey, payloadJson),
  onLaunchRequest: (callback) => {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('folio:launchRequest', (_event, payload) => {
      callback(payload);
    });
  },
  showReadyNotification: (payload) => {
    ipcRenderer.send('folio:showReadyNotification', payload);
  },
  onNotificationClicked: (callback) => {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('folio:notificationClicked', (_event, id) => {
      callback(id);
    });
  },
  folioDrop: {
    detectInfo: () => ipcRenderer.invoke('folioDrop:detectInfo'),
    start: (identityJson) => ipcRenderer.invoke('folioDrop:start', identityJson),
    updateIdentity: (identityJson) =>
      ipcRenderer.invoke('folioDrop:updateIdentity', identityJson),
    stop: () => ipcRenderer.invoke('folioDrop:stop'),
    refreshDiscovery: () => ipcRenderer.invoke('folioDrop:refreshDiscovery'),
    probePeer: (host, port) => ipcRenderer.invoke('folioDrop:probePeer', host, port),
    sendFile: (requestJson, bytes) =>
      ipcRenderer.invoke('folioDrop:sendFile', requestJson, bytes),
    respondOffer: (offerId, accept) =>
      ipcRenderer.invoke('folioDrop:respondOffer', offerId, accept),
    onPeers: (callback) => {
      if (typeof callback !== 'function') return;
      ipcRenderer.on('folioDrop:peers', (_e, data) => callback(data));
    },
    onOffer: (callback) => {
      if (typeof callback !== 'function') return;
      ipcRenderer.on('folioDrop:offer', (_e, data) => callback(data));
    },
    onProgress: (callback) => {
      if (typeof callback !== 'function') return;
      ipcRenderer.on('folioDrop:progress', (_e, data) => callback(data));
    },
    onReceived: (callback) => {
      if (typeof callback !== 'function') return;
      ipcRenderer.on('folioDrop:received', (_e, meta, bytes) =>
        callback(meta, bytes),
      );
    },
  },
});
