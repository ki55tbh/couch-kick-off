# Shadow data (never published)

Jekyll, which builds the GitHub Pages site, skips every folder whose name starts with "_",
so nothing in this folder is served at couchkickoff.co.uk. Nothing in tools/build_pages.mjs or
index.html reads it either. tools/shadow_check.py checks it and proves none of it reaches the site.

- women-teams.txt: one line per women's team: official name|our name|our men's club with the same identity, or -|women-only club (yes/no)
- wcl.txt: UEFA Women's Champions League fixtures, same layout as RAW plus a source field:
  YYYY-MM-DD HH:MM|Home|Away|WCL|CHANNELS|note|source
  Times are UK time. Channel DIS = Disney+ (all 75 matches, 2025/26 to 2029/30). Any other
  UK broadcaster only with its own announcement of that match, named in the source field.
- wsl.txt: Barclays WSL fixtures, same layout with WSL. Channels S (Sky Sports), BBC, WSL YouTube, or TBC
  (pick not announced; provisional time from the season list). Source: WSL Football's live fixture list.
