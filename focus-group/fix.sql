DROP TABLE IF EXISTS panel_forecasts;

CREATE TABLE IF NOT EXISTS panel_forecasts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    target_company TEXT NOT NULL,
    forecast_date DATETIME DEFAULT CURRENT_TIMESTAMP,
    churn_probability REAL NOT NULL,
    consensus_reasoning TEXT NOT NULL,
    agent_details TEXT
);