import type { Extraction, ExtractionEvent } from "./api/schema";
import { prepareImage } from "./prepare-image";

export async function extract(
	file: Blob,
	signal: AbortSignal,
	onPartial: (partial: Partial<Extraction>) => void
): Promise<Extraction> {
	const body = await prepareImage(file, signal);
	const response = await fetch("/api", { method: "POST", body, signal });
	if (!response.ok) throw new Error(await response.text());
	if (!response.body) throw new Error();

	const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
	const partial: Partial<Extraction> = {};
	let buffer = "";

	while (true) {
		const { done, value } = await reader.read();
		if (done) throw new Error();

		// Network chunks can split an event or contain several events.
		const lines = (buffer + value).split("\n");
		buffer = lines.pop()!;
		for (const line of lines) {
			const event = JSON.parse(line) as ExtractionEvent;
			if ("result" in event) return event.result;
			const { field, delta } = event;
			partial[field] = (partial[field] ?? "") + delta;
		}
		if (lines.length) onPartial({ ...partial });
	}
}
