import { MAX_UPLOAD_BYTES } from "./utils";

export async function prepareImage(
	file: Blob,
	signal: AbortSignal
): Promise<Blob> {
	// Keep small screenshots and GIFs that already fit unchanged.
	if (
		file.size <= 500_000 ||
		(file.type === "image/gif" && file.size <= MAX_UPLOAD_BYTES)
	) {
		return file;
	}

	const canvas = document.createElement("canvas");
	let bitmap: ImageBitmap | undefined;
	try {
		bitmap = await createImageBitmap(file);
		const context = canvas.getContext("2d");
		if (!context) throw new Error("Canvas unavailable");

		signal.throwIfAborted();
		canvas.width = bitmap.width;
		canvas.height = bitmap.height;
		context.drawImage(bitmap, 0, 0);

		// JPEG would turn transparent backgrounds black and hide dark text.
		const format =
			file.type !== "image/jpeg" && hasTransparency(context)
				? "image/webp"
				: "image/jpeg";

		const encode = async (quality: number) => {
			const blob = await new Promise<Blob | null>((resolve) =>
				canvas.toBlob(resolve, format, quality)
			);
			signal.throwIfAborted();
			return blob;
		};

		let blob = await encode(0.9);
		if (file.size <= MAX_UPLOAD_BYTES) {
			return blob && blob.size < file.size ? blob : file;
		}

		// Lower quality before sacrificing resolution. Browsers without WebP
		// encoding return PNG, which ignores the quality setting.
		if (blob && blob.size > MAX_UPLOAD_BYTES && blob.type !== "image/png") {
			blob = await encode(0.8);
		}
		while (!blob || blob.size > MAX_UPLOAD_BYTES) {
			// Encoded size roughly follows pixel count. Always shrink at least 5%.
			const scale = blob
				? Math.min(0.95, Math.sqrt(MAX_UPLOAD_BYTES / blob.size))
				: 0.8;
			canvas.width = Math.floor(canvas.width * scale);
			canvas.height = Math.floor(canvas.height * scale);
			if (!canvas.width || !canvas.height)
				throw new Error("Cannot resize image");
			context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
			blob = await encode(0.8);
		}
		return blob;
	} catch {
		signal.throwIfAborted();
		if (file.size <= MAX_UPLOAD_BYTES) return file;
		throw new Error("Couldn’t compress this image. Try a smaller image.");
	} finally {
		bitmap?.close();
		canvas.width = canvas.height = 0;
	}
}

function hasTransparency(context: CanvasRenderingContext2D) {
	const { width, height } = context.canvas;
	// Read strips to avoid another full-size RGBA copy of a large image.
	for (let y = 0; y < height; y += 256) {
		const pixels = context.getImageData(
			0,
			y,
			width,
			Math.min(256, height - y)
		).data;
		for (let i = 3; i < pixels.length; i += 4) {
			if (pixels[i] < 255) return true;
		}
	}
	return false;
}
