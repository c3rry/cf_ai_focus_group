import { useState, useEffect, useMemo } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import zoomPlugin from 'chartjs-plugin-zoom';
import './App.css';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, zoomPlugin);

const WORKER_URL = "https://focus-group.focus-group.workers.dev";

const BRAND_COLORS = {
  netflix: '#E50914',
  spotify: '#1DB954',
  apple: '#A2AAAD',
  meta: '#0668E1',
  google: '#DB4437',
  amazon: '#FF9900',
  tesla: '#E31937',
  cloudflare: '#F38020',
  default: '#6366f1'
};

const AGENT_COLORS = [
  '#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', 
  '#ec4899', '#06b6d4', '#84cc16', '#6366f1', '#f43f5e'
];

const DEFAULT_AGENTS = [
  { age: "24", race: "Hispanic", gender: "Female", income: "$35k" },
  { age: "45", race: "White", gender: "Male", income: "$85k" },
  { age: "32", race: "Black", gender: "Female", income: "$60k" },
  { age: "55", race: "White", gender: "Female", income: "$120k" },
  { age: "29", race: "Asian", gender: "Male", income: "$95k" },
  { age: "19", race: "Mixed", gender: "Non-binary", income: "$15k" },
  { age: "62", race: "White", gender: "Male", income: "$45k" },
  { age: "38", race: "Hispanic", gender: "Male", income: "$70k" },
  { age: "50", race: "Black", gender: "Male", income: "$55k" },
  { age: "27", race: "White", gender: "Female", income: "$40k" }
];

const safeParse = (data) => {
  if (!data) return [];
  try {
    const parsed = JSON.parse(data);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
};

export default function App() {
  const [company, setCompany] = useState('Netflix');
  const [query, setQuery] = useState('Analyze recent pricing changes.');
  const [forecasts, setForecasts] = useState([]);
  const [history, setHistory] = useState([]);
  const [status, setStatus] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [progress, setProgress] = useState(0);
  
  const [timeScale, setTimeScale] = useState('50y');
  const [selectedPointIndex, setSelectedPointIndex] = useState(null);
  
  const [agents, setAgents] = useState(DEFAULT_AGENTS);
  const [newAgent, setNewAgent] = useState({ age: '', race: '', gender: '', income: '' });

  const normalizedCompany = company.toLowerCase().trim();
  const themeColor = BRAND_COLORS[normalizedCompany] || BRAND_COLORS.default;

  // NOW FILTERS BY COMPANY IN THE URL
  const fetchForecasts = async (targetCompany) => {
    if (!targetCompany) return;
    try {
      const res = await fetch(`${WORKER_URL}/api/forecasts?company=${targetCompany}`);
      const data = await res.json();
      setForecasts(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Forecast fetch error:", err);
    }
  };

  const fetchHistory = async (targetCompany) => {
    if (!targetCompany) return;
    setIsLoadingHistory(true);
    try {
      const res = await fetch(`${WORKER_URL}/api/history?company=${targetCompany}`);
      const data = await res.json();
      setHistory(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("History fetch error:", err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    fetchForecasts(company);
    fetchHistory(company);
  }, []);

  const handleAddAgent = () => {
    if (newAgent.age && newAgent.race && newAgent.gender && newAgent.income) {
      setAgents([...agents, newAgent]);
      setNewAgent({ age: '', race: '', gender: '', income: '' });
    }
  };

  const removeAgent = (index) => {
    setAgents(agents.filter((_, i) => i !== index));
  };

  const runAnalysis = async () => {
    if (!company || !query || agents.length === 0) return;
    setIsLoading(true);
    setProgress(0);
    setStatus(`Workflow started! Agents are analyzing ${company}...`);
    setSelectedPointIndex(null); 
    
    // Fetch fresh company history before we run live analysis
    await fetchHistory(company);
    fetchForecasts(company); 

    const interval = setInterval(() => {
      setProgress(p => (p >= 95 ? 95 : p + 3.3));
    }, 1000);
    
    try {
      await fetch(`${WORKER_URL}/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company, query, customAgents: agents })
      });
      
      setTimeout(() => {
        clearInterval(interval);
        setProgress(100);
        setStatus(`Analysis complete. Fetching agent thoughts for ${company}...`);
        fetchForecasts(company); // Fetch newly generated data
        setTimeout(() => {
          setIsLoading(false);
          setProgress(0);
          setStatus('');
        }, 1500);
      }, 45000);
    } catch (err) {
      clearInterval(interval);
      setProgress(0);
      setStatus(`Error: ${err.message}`);
      setIsLoading(false);
    }
  };

  const filterByTimeScale = (dateString, scale) => {
    const now = new Date();
    let d = new Date(dateString);
    if (isNaN(d.getTime())) {
        d = new Date(`${dateString}-01-01`); 
    }
    const diffDays = (now - d) / (1000 * 60 * 60 * 24);
    
    switch(scale) {
      case '1d': return diffDays <= 1;
      case '1w': return diffDays <= 7;
      case '1y': return diffDays <= 365;
      case '10y': return diffDays <= 3650;
      case '50y': return diffDays <= 18250;
      default: return true;
    }
  };

  const combinedData = useMemo(() => {
    const filteredHistory = history.filter(h => filterByTimeScale(h.year, timeScale));
    const reversedForecasts = [...forecasts].reverse();
    const filteredForecasts = reversedForecasts.filter(f => filterByTimeScale(f.forecast_date, timeScale));

    const historyPoints = filteredHistory.map(h => ({
      type: 'history',
      label: `${h.year}: ${h.event_name || 'Event'}`,
      sentiment: h.sentiment_score || 0,
      agent_scores: safeParse(h.agent_scores),
      agent_thoughts: safeParse(h.agent_thoughts),
      reasoning: `Historical Event: ${h.event_name || 'Unknown'}`
    }));

    const livePoints = filteredForecasts.map(f => ({
      type: 'live',
      label: new Date(f.forecast_date).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}),
      sentiment: f.consensus_sentiment || 0,
      agent_details: safeParse(f.agent_details),
      reasoning: f.consensus_reasoning || "Consensus derived."
    }));

    return [...historyPoints, ...livePoints];
  }, [history, forecasts, timeScale]);

  const chartLabels = combinedData.map(d => d.label);
  const consensusData = combinedData.map(d => d.sentiment);

  const chartDatasets = [
    {
      label: 'Consensus Sentiment',
      data: consensusData,
      borderColor: themeColor,
      backgroundColor: `${themeColor}33`,
      borderWidth: 4,
      pointRadius: 5,
      pointHoverRadius: 8,
      tension: 0.3,
      zIndex: 10
    }
  ];

  if (combinedData.length > 0) {
    agents.forEach((agent, index) => {
      const agentColor = AGENT_COLORS[index % AGENT_COLORS.length];
      
      const agentData = combinedData.map(point => {
        if (point.type === 'history') {
            const scores = point.agent_scores || [];
            return scores.length > 0 ? scores[index % scores.length] : null;
        } else {
            const details = point.agent_details || [];
            return details[index] ? details[index].sentiment_score : null;
        }
      });

      chartDatasets.push({
        label: `${agent.age}yo ${agent.race}`,
        data: agentData,
        borderColor: agentColor,
        backgroundColor: 'transparent',
        borderWidth: 1.5,
        borderDash: [5, 5],
        pointRadius: 3,
        pointHoverRadius: 6,
        tension: 0.3,
      });
    });
  }

  const chartData = {
    labels: chartLabels,
    datasets: chartDatasets,
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    color: '#9ca3af',
    onClick: (event, elements) => {
      if (elements.length > 0) {
        setSelectedPointIndex(elements[0].index);
      }
    },
    scales: {
      y: { min: -1, max: 1, grid: { color: '#374151' }, ticks: { color: '#9ca3af' } },
      x: { grid: { color: '#374151' }, ticks: { color: '#9ca3af', maxRotation: 45, minRotation: 45 } }
    },
    plugins: { 
      legend: { labels: { color: '#e5e7eb', boxWidth: 12 } },
      zoom: {
        pan: { enabled: true, mode: 'x' },
        zoom: { wheel: { enabled: true }, pinch: { enabled: true }, mode: 'x' }
      }
    }
  };

  const getSentimentStyle = (score) => {
    const intensity = Math.min(Math.abs(score || 0), 1);
    if ((score || 0) > 0) return { borderLeft: `4px solid rgba(34, 197, 94, 1)`, backgroundColor: `rgba(34, 197, 94, ${intensity * 0.2 + 0.05})` };
    return { borderLeft: `4px solid rgba(239, 68, 68, 1)`, backgroundColor: `rgba(239, 68, 68, ${intensity * 0.2 + 0.05})` };
  };

  const activePoint = combinedData.length > 0 
    ? (selectedPointIndex !== null ? combinedData[selectedPointIndex] : combinedData[combinedData.length - 1]) 
    : null;

  const displayAgents = agents.map((agent, i) => {
    if (!activePoint) return { ...agent, sentiment_score: 0, thought: "Waiting for analysis..." };
    
    if (activePoint.type === 'history') {
        const scores = activePoint.agent_scores || [];
        const thoughts = activePoint.agent_thoughts || [];
        return {
            ...agent,
            sentiment_score: scores.length > 0 ? (scores[i % scores.length] || 0) : 0,
            thought: thoughts.length > 0 ? (thoughts[i % thoughts.length] || "Data unavailable.") : "Data unavailable."
        }
    } else {
        const details = activePoint.agent_details || [];
        return {
            ...agent,
            sentiment_score: details[i]?.sentiment_score || 0,
            thought: details[i]?.thought || "Thought unavailable."
        }
    }
  });

  return (
    <div className="app-container">
      {progress > 0 && (
        <div className="progress-bar-container">
          <div className="progress-bar-fill" style={{ width: `${progress}%`, backgroundColor: themeColor }}></div>
        </div>
      )}

      <header style={{ borderBottomColor: themeColor }}>
        <h1>focus-group</h1>
        <p>Market intelligence via agentic workflows and BERT sentiment analysis</p>
      </header>

      <main>
        <div className="card control-panel" style={{ borderTop: `4px solid ${themeColor}` }}>
          <h2>Configure Demographic Panel</h2>
          <div className="agent-builder">
            <input type="text" placeholder="Age" value={newAgent.age} onChange={(e) => setNewAgent({...newAgent, age: e.target.value})} style={{ width: '80px' }} />
            <input type="text" placeholder="Race" value={newAgent.race} onChange={(e) => setNewAgent({...newAgent, race: e.target.value})} />
            <input type="text" placeholder="Gender" value={newAgent.gender} onChange={(e) => setNewAgent({...newAgent, gender: e.target.value})} />
            <input type="text" placeholder="Income" value={newAgent.income} onChange={(e) => setNewAgent({...newAgent, income: e.target.value})} />
            <button onClick={handleAddAgent} style={{ backgroundColor: '#374151' }}>+ Add Agent</button>
          </div>
          <div className="agent-list">
            {agents.map((ag, i) => (
              <span key={i} className="agent-chip" style={{ borderLeft: `3px solid ${AGENT_COLORS[i % AGENT_COLORS.length]}` }} onClick={() => removeAgent(i)}>
                {ag.age}yo {ag.race} {ag.gender} ({ag.income}) ✕
              </span>
            ))}
          </div>
          
          <div className="input-group" style={{ marginTop: '20px' }}>
            <input type="text" value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Target Company" />
            <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Research Query" className="query-input" />
            <button onClick={runAnalysis} disabled={isLoading} style={{ backgroundColor: themeColor }}>
              {isLoading ? 'Running Analysis...' : `Run Panel Analysis for ${company}`}
            </button>
          </div>
          {status && <p className="status-text" style={{ color: themeColor }}>{status}</p>}
        </div>

        <div className="dashboard-grid">
          <div className="card chart-container" style={{ borderTop: `4px solid ${themeColor}` }}>
            <div className="chart-header">
              <h2>Interactive Sentiment Tracker ({company})</h2>
              <div style={{display: 'flex', gap: '10px'}}>
                  {isLoadingHistory && <span style={{color: themeColor, fontSize: '0.8rem', alignSelf: 'center'}}>Researching...</span>}
                  <select className="timescale-select" value={timeScale} onChange={(e) => setTimeScale(e.target.value)}>
                    <option value="1d">Last 1 Day</option>
                    <option value="1w">Last 1 Week</option>
                    <option value="1y">Last 1 Year</option>
                    <option value="10y">Last 10 Years</option>
                    <option value="50y">Last 50 Years</option>
                  </select>
              </div>
            </div>
            <div className="chart-wrapper">
              {combinedData.length > 0 ? <Line data={chartData} options={chartOptions} /> : <p className="empty-state">No forecast data available for {company}.</p>}
            </div>
            <p style={{fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center', marginTop: '10px'}}>Click a point on the chart to read the agents' thoughts from that exact moment in time.</p>
            {activePoint && (
              <div className="reasoning-block" style={{ borderLeftColor: themeColor, marginTop: '20px' }}>
                <span className="timestamp">Consensus Reasoning ({activePoint.label})</span>
                <p>{activePoint.reasoning}</p>
              </div>
            )}
          </div>

          <div className="card thoughts-container" style={{ borderTop: `4px solid ${themeColor}` }}>
            <h2>{activePoint ? (activePoint.type === 'history' ? `Historical Thoughts: ${activePoint.label}` : `Live Thoughts: ${activePoint.label}`) : "Agent Thoughts"}</h2>
            <div className="thoughts-feed">
              {combinedData.length > 0 ? (
                displayAgents.map((agent, i) => (
                  <div key={i} className="thought-card" style={getSentimentStyle(agent.sentiment_score)}>
                    <div className="thought-header">
                      <div>
                        <span className="agent-dot" style={{ backgroundColor: AGENT_COLORS[i % AGENT_COLORS.length] }}></span>
                        <strong>{agent.age}yo {agent.race} {agent.gender}</strong>
                      </div>
                      <div className="badge-group">
                         <span className="sentiment-badge" style={{ color: (agent.sentiment_score || 0) > 0 ? '#4ade80' : '#f87171' }}>
                           BERT: {(agent.sentiment_score || 0).toFixed(2)}
                         </span>
                         <span className="income-badge">{agent.income}</span>
                      </div>
                    </div>
                    <p className="thought-text">"{agent.thought}"</p>
                  </div>
                ))
              ) : (
                <p className="empty-state">Run an analysis to generate agent thoughts.</p>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}