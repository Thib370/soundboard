# Soundboard Mic bridge (contract)
Loopback only (`127.0.0.1:8790`, falls back to 8791/8792), WebSocket, max 8 clients, 3 bad tokens = lockout.
Origin must be allowed (defaults: NAS `http://192.168.1.11`, `http://localhost:4200`, `http://127.0.0.1:4200`, plus `bridge.json` origins).
Token: `%APPDATA%\soundboard-mic\bridge.json` -> `{token}`. First message: `{t:"auth",token}`; then `ready`, then `state` pushes `{t:"state",seq,ts,data}`.
`data`: `samples[{id,name,folder}]`, `playing[ids]`, `mix{muted,nodes{sb,out,mic,cu:{vol,mute,name}},arrows,apps,ret,micName,outName}`, teams/call state.
Commands (each acked `{t:"ack",id}` or `{t:"error",code}`): `play{id}` `stop` `micmute{muted}` `mute{muted}` `set{node,field:vol|mute,value[,exe]}` `arrow{id,on}` `ret{id,on}` `apps` `levels{on}` `sync` `ping` `leave` `brief` `voice{text}` `join{...}`.
Clients: PROne web page, RemoteScreen `agent/mix.py`, BRemote receiver (`windows/bremote/sb.py`, exposes only sb_state/sb_play/sb_stop/sb_micmute/sb_set to the phone).
Stability rule: do not rename or remove existing messages (3 clients depend on them).
