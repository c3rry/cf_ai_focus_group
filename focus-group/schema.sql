DROP TABLE IF EXISTS panel_forecasts;
DROP TABLE IF EXISTS company_history;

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
    consensus_sentiment REAL NOT NULL,
    consensus_reasoning TEXT NOT NULL,
    agent_details TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS company_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    target_company TEXT NOT NULL,
    year TEXT NOT NULL,
    event_name TEXT NOT NULL,
    sentiment_score REAL NOT NULL,
    agent_scores TEXT NOT NULL,
    agent_thoughts TEXT NOT NULL
);