# Spray wall prompts

A one-page app that rolls random set prompts for a spray wall or training board: hold types, movement qualities and key moves, with adjustable weights and a "spice" setting for how complex prompts get.

Everything is in `index.html`. Edit the `CONFIG` section at the top of the script to change the vocabulary and default weights. Open the page with `#selftest` at the end of the URL to run the built-in checks.

Deploy: `./deploy.sh "message"` commits, pushes and waits for GitHub Pages to publish.
