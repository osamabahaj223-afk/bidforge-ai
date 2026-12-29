BidForge AI on Windows
======================

You need Docker Desktop, open and showing "Engine running". Double-click a file to use it.
Each file opens a window that says what it did; press any key to close it.

START-BIDFORGE         Start BidForge and open it in your browser (http://localhost:3000).
                       The first start downloads and builds everything: 5 to 15 minutes.
STOP-BIDFORGE          Stop BidForge. Your workspaces, files and settings are kept.
CHECK-STATUS           Show which parts are running, whether demo mode is on, and the addresses.
BACKUP-BIDFORGE        Save the database, uploaded files and keys in one file locked with a password
                       you choose. Copy it off this PC. RUNBOOKS/backup-restore.md says how to restore.

Private keys
------------
The first time any of these files runs, it makes private keys for this PC and saves them in the .env
file next to compose.yaml. Keep that file private: do not email it or put it in git. If it is lost,
everyone signs in again, saved AI keys are entered again and authenticator apps are set up again.

Demo mode
---------
Demo mode adds two sample workspaces (Riyadh and Jeddah) with a published demo password, for trying
BidForge out. It is off on a new PC; on a PC that already used it, it stays on until you turn it off.

DEMO-MODE-OFF          Turn the demo workspaces off. If you have no real workspace yet, it offers to
                       create one first, so you can still sign in. The sample data is kept, hidden.
DEMO-MODE-ON           Turn the demo workspaces back on.
CREATE-WORKSPACE       Create a real workspace for your company and its first admin. The temporary
                       password is shown once: write it down, sign in, then change it.

Using BidForge from another computer
------------------------------------
BidForge keeps running on this PC. Other computers on the same network (the same Wi-Fi or office
network) open it in their browser by this PC's address. They do not need Docker or anything else.

SHARE-ON-NETWORK-ON    Start sharing. It finds this PC's address (you can type another) and shows
                       the address for the other computers, such as https://192.168.1.20:8443.
SHARE-ON-NETWORK-OFF   Stop sharing. BidForge then opens on this PC only.

Good to know:
- The connection is encrypted (HTTPS) with a certificate made on this PC. The first time, the other
  computer's browser warns that the connection is not private. Click Advanced, then Continue, or install
  BidForge-network-certificate.crt from this folder on that computer (double-click it, Install
  Certificate, Local Machine, Trusted Root Certification Authorities) to stop the warning.
- This PC must stay on, awake and running BidForge.
- If the other computer cannot connect: set this PC's network to Private (Settings, Network and
  internet, your network, Network profile type), and allow Docker Desktop through Windows Firewall for
  Private networks.
- If this PC gets a new address (for example after a router restart), run SHARE-ON-NETWORK-ON again.
- With demo mode on, anyone on your network can sign in to the demo workspaces with the published
  demo password. They hold sample data only. Turn demo mode off when real people use BidForge.
- This is for an office or home network. For access over the internet, use a real server with a proper
  domain name and certificate (deploy/README.md).

If an AI key says "The provider could not be reached"
------------------------------------------------------
BidForge (inside Docker) talks to OpenAI, Anthropic or Google itself, not through your browser, so a
website that opens fine in Chrome can still be blocked for BidForge. The AI keys page now says which
of these it is, and "docker compose logs app" shows the error code as ai.provider_unreachable.
- "could not look up the provider's address": this PC is offline, or Docker lost its connection after
  sleep or a VPN change. Restart Docker Desktop, then START-BIDFORGE.
- "blocked by a certificate check": an antivirus (for example its "HTTPS scanning" or "web shield")
  or a company network is opening secure connections. Turn that scanning off for Docker Desktop, or
  ask your IT team to allow generativelanguage.googleapis.com, api.openai.com and api.anthropic.com.
- "refused or cut off": a firewall, VPN or company proxy is blocking it. If your network needs a
  proxy, put BIDFORGE_HTTPS_PROXY=http://your-proxy:port in the .env file next to compose.yaml and run
  START-BIDFORGE again.
Until the key can reach its provider, the Model box offers a list of common models to pick from.
