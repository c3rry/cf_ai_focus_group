import { WorkflowEntrypoint, WorkflowStep, WorkflowEvent } from 'cloudflare:workers';

export interface Env {
	AI: any;
	VECTORIZE: VectorizeIndex;
	panel_db: D1Database;
	MY_WORKFLOW: any;
}

export class MyWorkflow extends WorkflowEntrypoint<Env, any> {
	async run(event: WorkflowEvent<any>, step: WorkflowStep) {
		return { status: "Workflow is ready to be built in Step 3!" };
	}
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);

		if (request.method === "POST" && url.pathname === "/ingest") {
			try {
				const { company, text, platform } = await request.json<{ company: string, text: string, platform?: string }>();

				if (!company || !text) {
					return new Response("Missing 'company' or 'text' in payload", { status: 400 });
				}

				const embeddingResponse = await env.AI.run('@cf/baai/bge-base-en-v1.5', {
					text: [text]
				});
				const vectorValues = embeddingResponse.data[0];

				const recordId = crypto.randomUUID();

				await env.VECTORIZE.insert([{
					id: recordId,
					values: vectorValues,
					namespace: company.toLowerCase()
				}]);

				await env.panel_db.prepare(
					`INSERT INTO scraped_context (id, target_company, raw_text, source_platform) VALUES (?, ?, ?, ?)`
				).bind(recordId, company.toLowerCase(), text, platform || "unknown").run();

				return Response.json({
					success: true,
					id: recordId,
					message: `Successfully embedded and saved sentiment for ${company}`
				});

			} catch (error: any) {
				return new Response(`Error: ${error.message}`, { status: 500 });
			}
		}

		return new Response("Synthetic Panel API is running. Send a POST to /ingest to add data.");
	},
};