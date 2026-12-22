# Muse File Manager - source code

Source code Space "Muse File Manager": file manager read-only untuk
menjelajahi folder ~/workspace, dengan pencarian global, filter tipe file,
dan preview dokumen, Markdown, kode, audio, dan video.

## Isi zip ini
- client/ (source React, tanpa dist hasil build)
- server/src/ (actions, privileged, schema)
- drizzle/0001 dan 0002 (struktur tabel snapshot)
- package.json, bun.lock, bunfig.toml, tsconfig, space.json, icon.webp

## Sengaja tidak disertakan
- node_modules (dependency, install ulang)
- app.db dan file database lain (snapshot workspace asal, tidak relevan
  untuk Muse lain)
- drizzle/0003 seed snapshot lama
- cache, audits, dan hasil build (dist/.space-build)

## Cara pakai di Muse lain
Space tidak bisa dipindah/install langsung antar-Muse. Berikan zip ini ke
Muse tujuan dan minta dia membangun ulang Space yang sama di environment-nya
sendiri memakai source ini sebagai acuan, lalu membuat snapshot pertamanya
dari workspace-nya sendiri. Snapshot di-refresh otomatis jam 07.00 dan
19.00 WIB, plus refresh manual. Space ini read-only: tidak ada hapus,
rename, atau edit file.
