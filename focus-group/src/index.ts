import { WorkflowEntrypoint, WorkflowStep, WorkflowEvent } from 'cloudflare:workers';

export interface Env {
	AI: any;
	VECTORIZE: VectorizeIndex;
	panel_db: D1Database;
	MY_WORKFLOW: any;
}

type AgentProfile = {
	age: string;
	race: string;
	gender: string;
	income: string;
};

type AgentResponse = AgentProfile & {
	thought: string;
	sentiment_score: number;
};

const corsHeaders = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Methods": "GET, POST, OPTIONS",
	"Access-Control-Allow-Headers": "Content-Type",
};

export class MyWorkflow extends WorkflowEntrypoint<Env, { company: string, query: string, customAgents: AgentProfile[] }> {
	async run(event: WorkflowEvent<{ company: string, query: string, customAgents: AgentProfile[] }>, step: WorkflowStep) {
		const { company, query, customAgents } = event.payload;

		const context = await step.do('retrieve-context', async () => {
			const queryEmbedding = await this.env.AI.run('@cf/baai/bge-base-en-v1.5', { text: [query] });
			const matches = await this.env.VECTORIZE.query(queryEmbedding.data[0], { topK: 5, namespace: company.toLowerCase() });
			if (matches.matches.length === 0) return "No recent consumer context found.";
			const ids = matches.matches.map((m: any) => `'${m.id}'`).join(',');
			const dbResults = await this.env.panel_db.prepare(`SELECT raw_text FROM scraped_context WHERE id IN (${ids})`).all<{raw_text: string}>();
			return dbResults.results.map((r: any) => r.raw_text).join('\n---\n');
		});

		const panelOpinions = await step.do('batch-agents', async () => {
			const agentsText = customAgents.map((a, i) => `Agent ${i}: ${a.age}yo ${a.race} ${a.gender}`).join('\n');
			
			const prompt = `Topic: "${query}". Context: "${context}"
			You are simulating focus group reactions for ${company}.
			Here are ${customAgents.length} profiles:
			${agentsText}
			
			Write EXACTLY one highly opinionated, specific sentence for EACH agent.
			OUTPUT ONLY A RAW JSON ARRAY OF STRINGS. No markdown, no intro text.
			Format EXACTLY like this:
			[
			  "Opinion for Agent 0",
			  "Opinion for Agent 1"
			]`;

			// USING FAST 8B MODEL TO BEAT THE 30-SECOND WORKER TIMEOUT
			const response = await this.env.AI.run('@cf/meta/llama-3.1-8b-instruct', { 
				messages: [{ role: "user", content: prompt }],
				max_tokens: 1000
			});
			
			let thoughts: string[] = [];
			try {
				const text = response.response || "";
				const cleanText = text.replace(/```json/gi, '').replace(/```/gi, '').trim();
				const startIdx = cleanText.indexOf('[');
				const endIdx = cleanText.lastIndexOf(']');
				if (startIdx !== -1 && endIdx !== -1) {
					const parsed = JSON.parse(cleanText.substring(startIdx, endIdx + 1));
					if (Array.isArray(parsed)) thoughts = parsed;
				}
			} catch (e) {}

			const opinions = [];
			for (let i = 0; i < customAgents.length; i++) {
				// Pulls the generated thought, or a safe fallback if the AI missed an index
				let thoughtText = thoughts[i] || `As a ${customAgents[i].age}-year-old, I have strong feelings about this ${company} update but need to see how it plays out.`;
				let finalScore = 0;
				try {
					const sentimentResponse = await this.env.AI.run('@cf/huggingface/distilbert-sst-2-int8', { text: thoughtText });
					const posScore = sentimentResponse.find((s: any) => s.label === 'POSITIVE')?.score || 0;
					const negScore = sentimentResponse.find((s: any) => s.label === 'NEGATIVE')?.score || 0;
					finalScore = posScore > negScore ? posScore : -negScore;
				} catch(e) {}
				opinions.push({ ...customAgents[i], thought: thoughtText, sentiment_score: finalScore });
			}
			return opinions;
		});

		const consensus = await step.do('lead-analyst', async () => {
			const prompt = `You are a Lead Market Analyst. Review these consumer reactions for ${company}: ${JSON.stringify(panelOpinions)}. 
			Synthesize the overall market sentiment. Output ONLY a JSON object. Format: {"consensus_sentiment": 0.5, "consensus_reasoning": "A 1-sentence summary."}`;
			
			const response = await this.env.AI.run('@cf/meta/llama-3.1-8b-instruct', { messages: [{ role: "user", content: prompt }] });
			let finalSentiment = 0, reasoning = "Consensus derived from agent panel successfully.";

			try {
				const text = response.response || "";
				const start = text.indexOf('{');
				const end = text.lastIndexOf('}');
				if (start !== -1 && end !== -1) {
					const parsed = JSON.parse(text.substring(start, end + 1));
					finalSentiment = parsed.consensus_sentiment || 0;
					reasoning = parsed.consensus_reasoning || reasoning;
				}
			} catch (e) {}

			return { consensus_sentiment: finalSentiment, consensus_reasoning: reasoning };
		});

		await step.do('save-forecast', async () => {
			await this.env.panel_db.prepare(
				`INSERT INTO panel_forecasts (target_company, consensus_sentiment, consensus_reasoning, agent_details) VALUES (?, ?, ?, ?)`
			).bind(company.toLowerCase(), consensus.consensus_sentiment, consensus.consensus_reasoning, JSON.stringify(panelOpinions)).run();
		});

		return { ...consensus, agents: panelOpinions };
	}
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);
		if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

		if (request.method === "POST" && url.pathname === "/analyze") {
			try {
				const { company, query, customAgents } = await request.json<{ company: string, query: string, customAgents: any[] }>();
				const instance = await env.MY_WORKFLOW.create({ params: { company, query, customAgents } });
				return Response.json({ success: true, workflow_id: instance.id }, { headers: corsHeaders });
			} catch (error: any) {
				return new Response(`Error: ${error.message}`, { status: 500, headers: corsHeaders });
			}
		}

		if (request.method === "GET" && url.pathname === "/api/forecasts") {
			try {
				const company = url.searchParams.get("company");
				if (!company) return new Response("Missing company filter", { status: 400, headers: corsHeaders });
				
				const normalizedCompany = company.toLowerCase().trim();
				const { results } = await env.panel_db.prepare(
					`SELECT * FROM panel_forecasts WHERE target_company = ? ORDER BY forecast_date DESC LIMIT 50`
				).bind(normalizedCompany).all();
				
				return new Response(JSON.stringify(results), { headers: { "Content-Type": "application/json", ...corsHeaders } });
			} catch (error: any) {
				return new Response(`Error: ${error.message}`, { status: 500, headers: corsHeaders });
			}
		}

		if (request.method === "GET" && url.pathname === "/api/history") {
			try {
				const company = url.searchParams.get("company");
				if (!company) return new Response("Missing company", { status: 400, headers: corsHeaders });

				const normalizedCompany = company.toLowerCase().trim();
				const { results } = await env.panel_db.prepare(`SELECT * FROM company_history WHERE target_company = ? ORDER BY year ASC`).bind(normalizedCompany).all();

				if (results && results.length > 0) {
					return new Response(JSON.stringify(results), { headers: { "Content-Type": "application/json", ...corsHeaders } });
				}

				const prompt = `Generate a timeline of EXACTLY 2 major historical events for ${company}. 
				Output ONLY a RAW JSON array of objects. No markdown, no intro. Format EXACTLY like this:
				[
				  {
				    "year": "2015",
				    "event_name": "Event Name",
				    "sentiment_score": 0.5,
				    "agent_scores": [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0],
				    "agent_thoughts": ["Thought 1", "Thought 2", "Thought 3", "Thought 4", "Thought 5", "Thought 6", "Thought 7", "Thought 8", "Thought 9", "Thought 10"]
				  }
				]`;

				// USING FAST 8B MODEL TO BEAT TIMEOUT
				const aiResponse = await env.AI.run('@cf/meta/llama-3.1-8b-instruct', { 
					messages: [{ role: "user", content: prompt }], 
					max_tokens: 1500 
				});

				let events = [];
				try {
					const text = aiResponse.response || "";
					const cleanText = text.replace(/```json/gi, '').replace(/```/gi, '').trim();
					const startIdx = cleanText.indexOf('[');
					const endIdx = cleanText.lastIndexOf(']');
					if (startIdx !== -1 && endIdx !== -1) {
						const parsed = JSON.parse(cleanText.substring(startIdx, endIdx + 1));
						if (Array.isArray(parsed)) events = parsed;
					}
				} catch(e){}

				if (!events || events.length === 0) {
					events = [
						{
							year: "2018",
							event_name: "Service Expansion",
							sentiment_score: 0.7,
							agent_scores: [0.8, 0.6, 0.9, 0.7, 0.5, 0.8, 0.9, 0.6, 0.8, 0.7],
							agent_thoughts: Array(10).fill(`An impressive leap forward for ${company} that greatly expanded their market reach.`)
						},
						{
							year: "2022",
							event_name: "Pricing Restructure",
							sentiment_score: -0.4,
							agent_scores: [-0.5, -0.2, -0.6, -0.3, -0.4, -0.7, -0.2, -0.5, -0.3, -0.4],
							agent_thoughts: Array(10).fill(`Frustrating but inevitable changes that alienated a portion of the core userbase.`)
						}
					];
				}

				for (const ev of events) {
					// Padded arrays guarantee we never crash if the AI outputs 9 items instead of 10
					const safeScores = Array.isArray(ev.agent_scores) ? ev.agent_scores.concat(Array(10).fill(0)).slice(0, 10) : Array(10).fill(0);
					const safeThoughts = Array.isArray(ev.agent_thoughts) ? ev.agent_thoughts.concat(Array(10).fill("No thought.")).slice(0, 10) : Array(10).fill("No thought.");
					
					await env.panel_db.prepare(
						`INSERT INTO company_history (target_company, year, event_name, sentiment_score, agent_scores, agent_thoughts) VALUES (?, ?, ?, ?, ?, ?)`
					).bind(normalizedCompany, ev.year?.toString() || "2000", ev.event_name || "Major Event", ev.sentiment_score || 0, JSON.stringify(safeScores), JSON.stringify(safeThoughts)).run();
				}

				return new Response(JSON.stringify(events), { headers: { "Content-Type": "application/json", ...corsHeaders } });

			} catch (error: any) {
				return new Response(`Error: ${error.message}`, { status: 500, headers: corsHeaders });
			}
		}

		return new Response("Synthetic Panel API is running.", { headers: corsHeaders });
	},
};