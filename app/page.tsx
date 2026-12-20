"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import {
	IconAlertCircle,
	IconCheck,
	IconCopy,
	IconLoader2,
} from "@tabler/icons-react";
import { useObject } from "@ai-sdk/react";
import Image from "next/image";
import { z } from "zod";
import { isSupportedImageType, schema } from "@/app/utils";
import { track } from "@vercel/analytics";

type Extraction = z.infer<typeof schema>;

type State =
	| { status: "idle" }
	| { status: "loading"; imageUrl: string }
	| { status: "success"; imageUrl: string; result: Extraction }
	| { status: "error"; imageUrl?: string; message: string };

export default function Home() {
	const [isDraggingOver, setIsDraggingOver] = useState(false);
	const [state, setState] = useState<State>({ status: "idle" });
	const inputRef = useRef<HTMLInputElement>(null);
	const imageUrlRef = useRef<string | null>(null);
	const { copied: copiedAll, copy: copyAllText } = useCopy();

	const { submit, object, stop } = useObject({
		api: "/api",
		schema,
		onError: (error) => {
			setState((prev) => {
				if (prev.status !== "loading") return prev;
				return {
					status: "error",
					imageUrl: prev.imageUrl,
					message: formatErrorMessage(error),
				};
			});
		},
		onFinish: ({ object: result, error }) => {
			setState((prev) => {
				if (prev.status !== "loading") return prev;

				if (!error && result) {
					return {
						status: "success",
						imageUrl: prev.imageUrl,
						result,
					};
				}

				return {
					status: "error",
					imageUrl: prev.imageUrl,
					message:
						"Something went wrong while processing this image. Please try again.",
				};
			});
		},
	});

	useEffect(() => {
		return () => {
			if (imageUrlRef.current) {
				URL.revokeObjectURL(imageUrlRef.current);
			}
		};
	}, []);

	function revokeCurrentImage() {
		if (imageUrlRef.current) {
			URL.revokeObjectURL(imageUrlRef.current);
			imageUrlRef.current = null;
		}
	}

	function failUpload(message: string) {
		stop();
		revokeCurrentImage();
		setState({ status: "error", message });
	}

	async function uploadImage(file?: File | Blob) {
		if (!file) return;

		if (!isSupportedImageType(file.type)) {
			return failUpload(
				"Unsupported format. Only JPEG, PNG, GIF, and WEBP files are supported."
			);
		}

		if (file.size > 4.5 * 1024 * 1024) {
			return failUpload("Image too large, maximum file size is 4.5MB.");
		}

		let base64: string;
		try {
			base64 = await toBase64(file);
		} catch {
			return failUpload("Failed to read image.");
		}

		// roughly 4.5MB in base64
		if (base64.length > 6_464_471) {
			return failUpload("Image too large, maximum file size is 4.5MB.");
		}

		stop();
		revokeCurrentImage();

		const imageUrl = URL.createObjectURL(file);
		imageUrlRef.current = imageUrl;

		setState({ status: "loading", imageUrl });
		submit(base64);
	}

	function handleDragLeave() {
		setIsDraggingOver(false);
	}

	function handleDragOver(e: DragEvent) {
		setIsDraggingOver(true);
		e.preventDefault();
		e.stopPropagation();
		if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
	}

	async function handleDrop(e: DragEvent) {
		track("Drop");

		e.preventDefault();
		e.stopPropagation();
		setIsDraggingOver(false);

		const file = e.dataTransfer?.files?.[0];
		uploadImage(file);
	}

	useEffect(() => {
		addEventListener("paste", handlePaste);
		addEventListener("drop", handleDrop);
		addEventListener("dragover", handleDragOver);
		addEventListener("dragleave", handleDragLeave);

		return () => {
			removeEventListener("paste", handlePaste);
			removeEventListener("drop", handleDrop);
			removeEventListener("dragover", handleDragOver);
			removeEventListener("dragleave", handleDragLeave);
		};
	});

	async function handlePaste(e: ClipboardEvent) {
		track("Paste");
		const file = e.clipboardData?.files?.[0];
		uploadImage(file);
	}

	async function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
		track("Upload");
		const file = e.target.files?.[0];
		e.target.value = "";
		uploadImage(file);
	}

	function copyBoth() {
		if (state.status !== "success") return;
		copyAllText(
			[state.result.description.trim(), state.result.text.trim()].join("\n\n")
		);
	}

	const imageUrl = state.status === "idle" ? undefined : state.imageUrl;

	return (
		<>
			<div
				className={clsx(
					"rounded-lg border-4 drop-shadow-xs text-gray-700 dark:text-gray-300 cursor-pointer border-dashed transition-colors ease-in-out bg-gray-100 dark:bg-gray-900 relative group select-none grow pointer-events-none [@media(hover:hover)]:pointer-events-auto",
					{
						"border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700":
							!isDraggingOver,
						"border-blue-300 dark:border-blue-700": isDraggingOver,
					}
				)}
				onClick={() => inputRef.current?.click()}
			>
				{imageUrl && (
					<Image
						src={imageUrl}
						unoptimized
						fill
						className="lg:object-contain object-cover min-h-16"
						alt="Uploaded image"
					/>
				)}

				<div
					className={clsx(
						"flex flex-col w-full h-full p-3 items-center justify-center text-center absolute bg-gray-100/70 dark:bg-gray-900/70 text-lg",
						{
							"opacity-0 group-hover:opacity-100 transition ease-in-out":
								imageUrl &&
								(state.status === "success" || state.status === "error"),
						}
					)}
				>
					{state.status === "loading" ? (
						<IconLoader2 className="animate-spin size-12" />
					) : (
						<>
							<p className="font-bold mb-4">Image to text, fast.</p>
							<p className="hidden [@media(hover:hover)]:block">
								Drop or paste anywhere, or click to upload.
							</p>

							<div className="w-56 space-y-4 [@media(hover:hover)]:hidden pointer-events-auto">
								<button className="rounded-full w-full py-3 bg-black dark:bg-white text-white dark:text-black">
									Tap to upload
								</button>

								<input
									type="text"
									onKeyDown={(e) => e.preventDefault()}
									placeholder="Hold to paste"
									onClick={(e) => e.stopPropagation()}
									className="text-center w-full rounded-full py-3 bg-gray-200 dark:bg-gray-800 placeholder-black dark:placeholder-white focus:bg-white dark:focus:bg-black focus:placeholder-gray-700 dark:focus:placeholder-gray-300 transition-colors ease-in-out focus:outline-hidden border-2 focus:border-blue-300 dark:focus:border-blue-700 border-transparent"
								/>
							</div>

							<p className="text-sm mt-3 text-gray-700 dark:text-gray-300">
								(images are not stored)
							</p>
						</>
					)}
				</div>

				<input
					type="file"
					className="hidden"
					ref={inputRef}
					onChange={handleInputChange}
					accept="image/jpeg, image/png, image/gif, image/webp"
				/>
			</div>

			{state.status !== "idle" && (
				<div className="space-y-3 basis-1/2 p-3 rounded-md bg-gray-100 dark:bg-gray-900 w-full drop-shadow-xs">
					{state.status === "error" ? (
						<div role="alert" className="space-y-1 select-none">
							<div className="flex items-center gap-2 text-red-600 dark:text-red-400 font-semibold">
								<IconAlertCircle className="size-5 shrink-0" />
								<h2>Couldn&apos;t process image</h2>
							</div>
							<p className="text-sm text-gray-700 dark:text-gray-300">
								{state.message}
							</p>
						</div>
					) : (
						<>
							<Section
								finished={state.status === "success"}
								content={
									state.status === "success"
										? state.result.description
										: object?.description
								}
							>
								Description
							</Section>
							<Section
								finished={state.status === "success"}
								content={
									state.status === "success" ? state.result.text : object?.text
								}
							>
								Text
							</Section>
							{state.status === "success" && state.result.text && (
								<button
									onClick={copyBoth}
									className="w-full lg:w-auto rounded-md underline hover:no-underline hover:bg-gray-200 dark:hover:bg-gray-800 flex items-center gap-2 select-none"
								>
									{copiedAll ? (
										<>
											<IconCheck className="size-4" /> Copied
										</>
									) : (
										<>
											<IconCopy className="size-4" /> Copy All
										</>
									)}
								</button>
							)}
						</>
					)}
				</div>
			)}
		</>
	);
}

function formatErrorMessage(error: Error): string {
	const message = error.message?.trim();

	if (
		!message ||
		message === "Failed to fetch the response." ||
		message.startsWith("<") ||
		message.length > 200
	) {
		return "Something went wrong while processing this image. Please try again.";
	}

	if (/failed to fetch|load failed|networkerror/i.test(message)) {
		return "Network error. Check your connection and try again.";
	}

	return message;
}

function toBase64(file: File | Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.readAsDataURL(file);
		reader.onload = () => {
			if (typeof reader.result !== "string") return;
			resolve(reader.result);
		};
		reader.onerror = (error) => reject(error);
	});
}

function useCopy() {
	const [copied, setCopied] = useState(false);
	const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		return () => {
			if (timeoutRef.current) clearTimeout(timeoutRef.current);
		};
	}, []);

	function copy(text: string) {
		navigator.clipboard.writeText(text);
		setCopied(true);
		if (timeoutRef.current) clearTimeout(timeoutRef.current);
		timeoutRef.current = setTimeout(() => setCopied(false), 1500);
	}

	return { copied, copy };
}

function Section({
	children,
	content,
	finished,
}: {
	children: string;
	content?: string;
	finished: boolean;
}) {
	const { copied, copy } = useCopy();

	const loading = !content && !finished;

	return (
		<div>
			{content && (
				<button
					className="float-right rounded-md p-1 hover:bg-gray-200 dark:hover:bg-gray-800 transition-colors ease-in-out"
					onClick={() => copy(content)}
					aria-label={copied ? "Copied to clipboard" : "Copy to clipboard"}
				>
					{copied ? <IconCheck /> : <IconCopy />}
				</button>
			)}
			<h2 className="font-semibold select-none text-gray-600 dark:text-gray-400">
				{children}
			</h2>

			{loading && (
				<div className="bg-gray-200 dark:bg-gray-800 animate-pulse rounded-sm w-full h-6" />
			)}
			{content && (
				<p className="whitespace-pre-wrap break-words">{content.trim()}</p>
			)}
			{finished && !content && (
				<p className="text-gray-600 dark:text-gray-400 select-none">
					No text was found in that image.
				</p>
			)}
		</div>
	);
}
