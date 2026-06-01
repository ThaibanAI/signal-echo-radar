# Signal Echo Radar

Signal Echo Radar is a separate static project for the idea we discussed: group duplicate vulnerability mentions into one echo signal.

What it does:
- Collapses repeated CVE / exploit mentions into a single card
- Scores each signal by source diversity and repetition
- Highlights exploited, advisory, research, and severity signals
- Works as a plain static app with a sample mode and optional live RSS mode

How to run locally:

```bash
python3 -m http.server 8000
```

Then open:

```text
http://localhost:8000
```

Files:
- index.html
- styles.css
- app.js

If you want, I can also turn this into a GitHub repo once you create the new repository or provide a token-based auth path.
