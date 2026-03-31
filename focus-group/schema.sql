CREATE TABLE IF NOT EXISTS scraped_context (
    id TEXT PRIMARY KEY,
    target_company TEXT NOT NULL,
    raw_text TEXT NOT NULL,
    source_platform TEXT,
    scraped_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS panel_forecasts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    target_company TEXT NOT NULL,
    forecast_date DATETIME DEFAULT CURRENT_TIMESTAMP,
    churn_probability REAL NOT NULL,
    consensus_reasoning TEXT NOT NULL
);