import { createTextStreamResponse, Output, streamText } from "ai";
import { isSupportedImageType, MAX_UPLOAD_BYTES } from "@/app/utils";
import { schema, type Extraction, type ExtractionEvent } from "./schema";

const systemPrompt = `Analyze this image for a fast alt-text and OCR utility.
DESCRIPTION: Write one concrete sentence of at most 30 words. Describe what the image is; do not quote or summarize its written content.
OCR: First identify the single primary content object. Transcribe every legible word and number inside that object, preserving useful line breaks. If the image is a screenshot, exclude app or browser chrome outside the primary post, email, document, code pane, card, or chart: status bars, navigation, sidebars, controls, recommendations, engagement counts, and unrelated panels. If there is no distinct focal object, transcribe all legible text. Never replace visible text with a summary.`;

export async function POST(req: Request) {
	const mediaType = req.headers.get("content-type") ?? "";
	if (!isSupportedImageType(mediaType)) {
		return new Response(
			"Unsupported format. Only JPEG, PNG, GIF, and WEBP files are supported.",
			{ status: 400 }
		);
	}

	if (Number(req.headers.get("content-length")) > MAX_UPLOAD_BYTES) {
		return new Response("Image exceeds the 4 MB upload limit.", {
			status: 413,
		});
	}

	const image = new Uint8Array(await req.arrayBuffer());
	if (!image.length) return new Response("Invalid image data", { status: 400 });
	if (image.length > MAX_UPLOAD_BYTES) {
		return new Response("Image exceeds the 4 MB upload limit.", {
			status: 413,
		});
	}

	const result = streamText({
		model: "openai/gpt-6-luna",
		maxOutputTokens: 800,
		abortSignal: req.signal,
		onError({ error }) {
			console.error(error);
		},
		providerOptions: {
			openai: {
				reasoningEffort: "none",
				textVerbosity: "low",
				reasoningSummary: null,
			},
		},
		output: Output.object({ schema }),
		instructions: systemPrompt,
		messages: [
			{
				role: "user",
				content: [
					{
						type: "file",
						data: image,
						mediaType,
					},
				],
			},
		],
	});

	// Send only new characters, not a growing snapshot on every token.
	const sent = { description: 0, text: 0 };
	const stream = result.partialOutputStream.pipeThrough(
		new TransformStream<Partial<Extraction>, string>({
			transform(partial, controller) {
				for (const field of ["description", "text"] as const) {
					const value = partial[field];
					if (!value || value.length <= sent[field]) continue;
					controller.enqueue(
						encode({ field, delta: value.slice(sent[field]) })
					);
					sent[field] = value.length;
				}
			},
			async flush(controller) {
				// Only a complete, schema-validated output can finish the upload.
				const output = await Promise.resolve(result.output).catch(() => null);
				if (output) controller.enqueue(encode({ result: output }));
			},
		})
	);

	return createTextStreamResponse({
		stream,
		headers: { "Content-Type": "application/x-ndjson" },
	});
}

function encode(event: ExtractionEvent) {
	return JSON.stringify(event) + "\n";
}
