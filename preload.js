const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  load: () => ipcRenderer.invoke('load'), save: c => ipcRenderer.invoke('save', c), read: p => ipcRenderer.invoke('read', p),
  saveRecording: b => ipcRenderer.invoke('save-recording', b), pick: () => ipcRenderer.invoke('pick'), importUrl: u => ipcRenderer.invoke('import-url', u), updateYtdlp: () => ipcRenderer.invoke('update-ytdlp'),
  teamsConnect: c => ipcRenderer.invoke('teams-connect', c), appRestart: () => ipcRenderer.invoke('app-restart'),
  teamsDisconnect: () => ipcRenderer.invoke('teams-disconnect'), teamsConfig: c => ipcRenderer.invoke('teams-config', c), teamsLaunch: () => ipcRenderer.invoke('teams-launch'),
  onTeamsStatus: f => ipcRenderer.on('teams-status', (_, d) => f(d)), bridgePush: s => ipcRenderer.send('bridge-push', s), bridgeInfo: () => ipcRenderer.invoke('bridge-info'), bridgeRotate: () => ipcRenderer.invoke('bridge-rotate'), bridgeAllow: o => ipcRenderer.invoke('bridge-allow', o),
  teamsBrief: () => ipcRenderer.invoke('teams-brief'), onTeamsBrief: f => ipcRenderer.on('teams-brief', (_, d) => f(d)),
  onTeamsCall: f => ipcRenderer.on('teams-call', (_, d) => f(d)), onTeamsLog: f => ipcRenderer.on('teams-log', (_, d) => f(d)),
  onPopupData: f => ipcRenderer.on('popup-data', (_, d) => f(d)), popupChoice: id => ipcRenderer.send('popup-choice', id),
  voiceAudio: b => ipcRenderer.send('voice-audio', b), voiceSilence: () => ipcRenderer.send('voice-silence'), tr: (k, a) => ipcRenderer.invoke('tr', k, a), as: (m, a) => ipcRenderer.invoke('as', m, a), onAsUpdate: f => ipcRenderer.on('as-update', (_, k, d) => f(k, d)), onVoiceAbort: f => ipcRenderer.on('voice-abort', () => f()), onMixSet: f => ipcRenderer.on('mix-set', (_, c) => f(c)), onMixArrow: f => ipcRenderer.on('mix-arrow', (_, id, on) => f(id, on)), bridgeLevels: o => ipcRenderer.send('bridge-levels', o), onLevelsSub: f => ipcRenderer.on('levels-sub', (_, on) => f(on)), onAppsRefresh: f => ipcRenderer.on('apps-refresh', () => f()), apps: (m, a) => ipcRenderer.invoke('apps', m, a), onRet: f => ipcRenderer.on('ret', (_, id, on) => f(id, on)), onMicMute: f => ipcRenderer.on('mic-mute', (_, v) => f(v)), onVoiceListen: f => ipcRenderer.on('voice-listen', () => f()), voiceText: t => ipcRenderer.send('voice-text', t), onVoiceToggle: f => ipcRenderer.on('voice-toggle', () => f()), onVoiceStatus: f => ipcRenderer.on('voice-status', (_, d) => f(d)),
  padNew: () => ipcRenderer.invoke('pad-new'),
  dash: (m, a) => ipcRenderer.invoke('dash', String(m), a && typeof a === 'object' ? a : {}), onDashState: f => ipcRenderer.on('dash-state', (_, d) => f(d)),
  prone: (m, a) => ipcRenderer.invoke('prone', m, a), onProneState: f => ipcRenderer.on('prone-state', (_, d) => f(d)), onProneTab: f => ipcRenderer.on('prone-tab', (_, t) => f(t)), onPronePcm: f => ipcRenderer.on('prone-pcm', (_, d) => f(d)),
  onPlay: f => ipcRenderer.on('play', (_, id) => f(id)), onStop: f => ipcRenderer.on('stop', () => f()),
});
