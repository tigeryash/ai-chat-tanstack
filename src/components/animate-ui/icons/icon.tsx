"use client";

import {
	type HTMLMotionProps,
	type LegacyAnimationControls,
	motion,
	type SVGMotionProps,
	type UseInViewOptions,
	useAnimation,
	type Variants,
} from "motion/react";
import * as React from "react";
import { useEffect } from "react";
import {
	Slot,
	type WithAsChild,
} from "@/components/animate-ui/primitives/animate/slot";
import { useIsInView } from "@/hooks/use-is-in-view";
import { usePrefersReducedMotion } from "@/lib/reduced-motion";
import { cn } from "@/lib/utils";

const staticAnimations = {
	path: {
		initial: { pathLength: 1 },
		animate: {
			pathLength: [0.05, 1],
			transition: {
				duration: 0.8,
				ease: "easeInOut",
			},
		},
	} as Variants,
	"path-loop": {
		initial: { pathLength: 1 },
		animate: {
			pathLength: [1, 0.05, 1],
			transition: {
				duration: 1.6,
				ease: "easeInOut",
			},
		},
	} as Variants,
} as const;

type StaticAnimations = keyof typeof staticAnimations;
type TriggerProp<T = string> = boolean | StaticAnimations | T;
type Trigger = TriggerProp<string>;

type AnimateIconContextValue = {
	controls: LegacyAnimationControls | undefined;
	animation: StaticAnimations | string;
	loop: boolean;
	loopDelay: number;
	active: boolean;
	animate?: Trigger;
	initialOnAnimateEnd?: boolean;
	completeOnStop?: boolean;
	persistOnAnimateEnd?: boolean;
	delay?: number;
};

type DefaultIconProps<T = string> = {
	animate?: TriggerProp<T>;
	animateOnHover?: TriggerProp<T>;
	animateOnTap?: TriggerProp<T>;
	animateOnView?: TriggerProp<T>;
	animateOnViewMargin?: UseInViewOptions["margin"];
	animateOnViewOnce?: boolean;
	animation?: T | StaticAnimations;
	loop?: boolean;
	loopDelay?: number;
	initialOnAnimateEnd?: boolean;
	completeOnStop?: boolean;
	persistOnAnimateEnd?: boolean;
	delay?: number;
};

type AnimateIconProps<T = string> = WithAsChild<
	HTMLMotionProps<"span"> &
		DefaultIconProps<T> & {
			children: React.ReactNode;
			asChild?: boolean;
		}
>;

type IconProps<T> = DefaultIconProps<T> &
	Omit<SVGMotionProps<SVGSVGElement>, "animate"> & {
		size?: number;
	};

type IconWrapperProps<T> = IconProps<T> & {
	icon: React.ComponentType<IconProps<T>>;
};

const AnimateIconContext = React.createContext<AnimateIconContextValue | null>(
	null,
);

function useAnimateIconContext() {
	const context = React.useContext(AnimateIconContext);
	if (!context)
		return {
			controls: undefined,
			animation: "default",
			loop: undefined,
			loopDelay: undefined,
			active: undefined,
			animate: undefined,
			initialOnAnimateEnd: undefined,
			completeOnStop: undefined,
			persistOnAnimateEnd: undefined,
			delay: undefined,
		};
	return context;
}

// A parent that renders us through `render` / `asChild` (Base UI's TooltipTrigger passes
// `onMouseLeave`) must not replace these handlers: the hover loop would never stop.
function composeEventHandlers<E extends React.SyntheticEvent<unknown>>(
	theirs?: (event: E) => void,
	ours?: (event: E) => void,
) {
	return (event: E) => {
		theirs?.(event);
		ours?.(event);
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyProps = {
	className?: string;
	style?: React.CSSProperties;
	onMouseEnter?: (event: React.MouseEvent<HTMLElement>) => void;
	onMouseLeave?: (event: React.MouseEvent<HTMLElement>) => void;
	onPointerDown?: (event: React.PointerEvent<HTMLElement>) => void;
	onPointerUp?: (event: React.PointerEvent<HTMLElement>) => void;
	[key: string]: unknown;
};

function AnimateIcon({
	asChild = false,
	animate = false,
	animateOnHover = false,
	animateOnTap = false,
	animateOnView = false,
	animateOnViewMargin = "0px",
	animateOnViewOnce = true,
	animation = "default",
	loop = false,
	loopDelay = 0,
	initialOnAnimateEnd = false,
	completeOnStop = false,
	persistOnAnimateEnd = false,
	delay = 0,
	children,
	onMouseEnter,
	onMouseLeave,
	onPointerDown,
	onPointerUp,
	...props
}: AnimateIconProps) {
	const controls = useAnimation();

	const [localAnimate, setLocalAnimate] = React.useState<boolean>(() => {
		if (animate === undefined || animate === false) return false;
		return delay <= 0;
	});
	const [currentAnimation, setCurrentAnimation] = React.useState<
		string | StaticAnimations
	>(typeof animate === "string" ? animate : animation);
	const [status, setStatus] = React.useState<"initial" | "animate">("initial");

	const delayRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	const loopDelayRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	const isAnimateInProgressRef = React.useRef<boolean>(false);
	const animateEndPromiseRef = React.useRef<Promise<void> | null>(null);
	const resolveAnimateEndRef = React.useRef<(() => void) | null>(null);
	const activeRef = React.useRef<boolean>(localAnimate);

	const runGenRef = React.useRef(0);
	const cancelledRef = React.useRef(false);

	const bumpGeneration = React.useCallback(() => {
		runGenRef.current++;
	}, []);

	// Hard rule 3 (not in upstream animate-ui): with "Reduce motion" on, icons stay still.
	const reducedMotion = usePrefersReducedMotion();

	const startAnimation = React.useCallback(
		(trigger: TriggerProp) => {
			if (reducedMotion) return;
			const next = typeof trigger === "string" ? trigger : animation;
			bumpGeneration();
			if (delayRef.current) {
				clearTimeout(delayRef.current);
				delayRef.current = null;
			}
			setCurrentAnimation(next);
			if (delay > 0) {
				setLocalAnimate(false);
				delayRef.current = setTimeout(() => {
					setLocalAnimate(true);
				}, delay);
			} else {
				setLocalAnimate(true);
			}
		},
		[animation, delay, bumpGeneration, reducedMotion],
	);

	const stopAnimation = React.useCallback(() => {
		bumpGeneration();
		if (delayRef.current) {
			clearTimeout(delayRef.current);
			delayRef.current = null;
		}
		if (loopDelayRef.current) {
			clearTimeout(loopDelayRef.current);
			loopDelayRef.current = null;
		}
		setLocalAnimate(false);
	}, [bumpGeneration]);

	React.useEffect(() => {
		activeRef.current = localAnimate;
	}, [localAnimate]);

	useEffect(() => {
		if (animate === undefined) return;
		setCurrentAnimation(typeof animate === "string" ? animate : animation);
		if (animate) startAnimation(animate as TriggerProp);
		else stopAnimation();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [animate, animation, startAnimation, stopAnimation]);

	useEffect(() => {
		return () => {
			if (delayRef.current) clearTimeout(delayRef.current);
			if (loopDelayRef.current) clearTimeout(loopDelayRef.current);
		};
	}, []);

	const viewOuterRef = React.useRef<HTMLElement>(null);
	const { ref: inViewRef, isInView } = useIsInView(viewOuterRef, {
		inView: !!animateOnView,
		inViewOnce: animateOnViewOnce,
		inViewMargin: animateOnViewMargin,
	});

	const startAnim = React.useCallback(
		async (anim: "initial" | "animate", method: "start" | "set" = "start") => {
			try {
				await controls[method](anim);
				setStatus(anim);
			} catch {
				return;
			}
		},
		[controls],
	);

	React.useEffect(() => {
		if (!animateOnView) return;
		if (isInView) startAnimation(animateOnView);
		else stopAnimation();
	}, [isInView, animateOnView, startAnimation, stopAnimation]);

	useEffect(() => {
		const gen = ++runGenRef.current;
		cancelledRef.current = false;

		async function run() {
			if (cancelledRef.current || gen !== runGenRef.current) {
				await startAnim("initial");
				return;
			}

			if (!localAnimate) {
				if (
					completeOnStop &&
					isAnimateInProgressRef.current &&
					animateEndPromiseRef.current
				) {
					try {
						await animateEndPromiseRef.current;
					} catch {
						// noop
					}
				}
				if (!persistOnAnimateEnd) {
					if (cancelledRef.current || gen !== runGenRef.current) {
						await startAnim("initial");
						return;
					}
					await startAnim("initial");
				}
				return;
			}

			if (loop) {
				if (cancelledRef.current || gen !== runGenRef.current) {
					await startAnim("initial");
					return;
				}
				await startAnim("initial", "set");
			}

			isAnimateInProgressRef.current = true;
			animateEndPromiseRef.current = new Promise<void>((resolve) => {
				resolveAnimateEndRef.current = resolve;
			});

			if (cancelledRef.current || gen !== runGenRef.current) {
				isAnimateInProgressRef.current = false;
				resolveAnimateEndRef.current?.();
				resolveAnimateEndRef.current = null;
				animateEndPromiseRef.current = null;
				await startAnim("initial");
				return;
			}

			await startAnim("animate");

			if (cancelledRef.current || gen !== runGenRef.current) {
				isAnimateInProgressRef.current = false;
				resolveAnimateEndRef.current?.();
				resolveAnimateEndRef.current = null;
				animateEndPromiseRef.current = null;
				await startAnim("initial");
				return;
			}

			isAnimateInProgressRef.current = false;
			resolveAnimateEndRef.current?.();
			resolveAnimateEndRef.current = null;
			animateEndPromiseRef.current = null;

			if (initialOnAnimateEnd) {
				if (cancelledRef.current || gen !== runGenRef.current) {
					await startAnim("initial");
					return;
				}
				await startAnim("initial", "set");
			}

			if (loop) {
				if (loopDelay > 0) {
					await new Promise<void>((resolve) => {
						loopDelayRef.current = setTimeout(() => {
							loopDelayRef.current = null;
							resolve();
						}, loopDelay);
					});

					if (cancelledRef.current || gen !== runGenRef.current) {
						await startAnim("initial");
						return;
					}
					if (!activeRef.current) {
						if (status !== "initial" && !persistOnAnimateEnd)
							await startAnim("initial");
						return;
					}
				} else {
					if (!activeRef.current) {
						if (status !== "initial" && !persistOnAnimateEnd)
							await startAnim("initial");
						return;
					}
				}
				if (cancelledRef.current || gen !== runGenRef.current) {
					await startAnim("initial");
					return;
				}
				await run();
			}
		}

		void run();

		return () => {
			cancelledRef.current = true;
			if (delayRef.current) {
				clearTimeout(delayRef.current);
				delayRef.current = null;
			}
			if (loopDelayRef.current) {
				clearTimeout(loopDelayRef.current);
				loopDelayRef.current = null;
			}
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [
		localAnimate,
		completeOnStop,
		persistOnAnimateEnd,
		initialOnAnimateEnd,
		loop,
		loopDelay,
		startAnim,
		status,
	]);

	const childProps = (
		React.isValidElement(children) ? (children as React.ReactElement).props : {}
	) as AnyProps;

	const handleMouseEnter = composeEventHandlers<React.MouseEvent<HTMLElement>>(
		composeEventHandlers(childProps.onMouseEnter, onMouseEnter),
		() => {
			if (animateOnHover) startAnimation(animateOnHover);
		},
	);

	const handleMouseLeave = composeEventHandlers<React.MouseEvent<HTMLElement>>(
		composeEventHandlers(childProps.onMouseLeave, onMouseLeave),
		() => {
			if (animateOnHover || animateOnTap) stopAnimation();
		},
	);

	const handlePointerDown = composeEventHandlers<
		React.PointerEvent<HTMLElement>
	>(composeEventHandlers(childProps.onPointerDown, onPointerDown), () => {
		if (animateOnTap) startAnimation(animateOnTap);
	});

	const handlePointerUp = composeEventHandlers<React.PointerEvent<HTMLElement>>(
		composeEventHandlers(childProps.onPointerUp, onPointerUp),
		() => {
			if (animateOnTap) stopAnimation();
		},
	);

	const content = asChild ? (
		<Slot
			ref={inViewRef}
			onMouseEnter={handleMouseEnter}
			onMouseLeave={handleMouseLeave}
			onPointerDown={handlePointerDown}
			onPointerUp={handlePointerUp}
			{...props}
		>
			{children}
		</Slot>
	) : (
		<motion.span
			ref={inViewRef}
			onMouseEnter={handleMouseEnter}
			onMouseLeave={handleMouseLeave}
			onPointerDown={handlePointerDown}
			onPointerUp={handlePointerUp}
			{...props}
		>
			{children}
		</motion.span>
	);

	return (
		<AnimateIconContext.Provider
			value={{
				controls,
				animation: currentAnimation,
				loop,
				loopDelay,
				active: localAnimate,
				animate,
				initialOnAnimateEnd,
				completeOnStop,
				delay,
			}}
		>
			{content}
		</AnimateIconContext.Provider>
	);
}

const pathClassName =
	"[&_[stroke-dasharray='1px_1px']]:![stroke-dasharray:1px_0px]";

function IconWrapper<T extends string>({
	size = 28,
	animation: animationProp,
	animate,
	animateOnHover,
	animateOnTap,
	animateOnView,
	animateOnViewMargin,
	animateOnViewOnce,
	icon: IconComponent,
	loop,
	loopDelay,
	persistOnAnimateEnd,
	initialOnAnimateEnd,
	delay,
	completeOnStop,
	className,
	...props
}: IconWrapperProps<T>) {
	const context = React.useContext(AnimateIconContext);

	if (context) {
		const {
			controls,
			animation: parentAnimation,
			loop: parentLoop,
			loopDelay: parentLoopDelay,
			active: parentActive,
			animate: parentAnimate,
			persistOnAnimateEnd: parentPersistOnAnimateEnd,
			initialOnAnimateEnd: parentInitialOnAnimateEnd,
			delay: parentDelay,
			completeOnStop: parentCompleteOnStop,
		} = context;

		const hasOverrides =
			animate !== undefined ||
			animateOnHover !== undefined ||
			animateOnTap !== undefined ||
			animateOnView !== undefined ||
			loop !== undefined ||
			loopDelay !== undefined ||
			initialOnAnimateEnd !== undefined ||
			persistOnAnimateEnd !== undefined ||
			delay !== undefined ||
			completeOnStop !== undefined;

		if (hasOverrides) {
			const inheritedAnimate: Trigger = parentActive
				? (animationProp ?? parentAnimation ?? "default")
				: false;

			const finalAnimate: Trigger = (animate ??
				parentAnimate ??
				inheritedAnimate) as Trigger;

			return (
				<AnimateIcon
					animate={finalAnimate}
					animateOnHover={animateOnHover}
					animateOnTap={animateOnTap}
					animateOnView={animateOnView}
					animateOnViewMargin={animateOnViewMargin}
					animateOnViewOnce={animateOnViewOnce}
					animation={animationProp ?? parentAnimation}
					loop={loop ?? parentLoop}
					loopDelay={loopDelay ?? parentLoopDelay}
					persistOnAnimateEnd={persistOnAnimateEnd ?? parentPersistOnAnimateEnd}
					initialOnAnimateEnd={initialOnAnimateEnd ?? parentInitialOnAnimateEnd}
					delay={delay ?? parentDelay}
					completeOnStop={completeOnStop ?? parentCompleteOnStop}
					asChild
				>
					<IconComponent
						size={size}
						className={cn(
							className,
							((animationProp ?? parentAnimation) === "path" ||
								(animationProp ?? parentAnimation) === "path-loop") &&
								pathClassName,
						)}
						{...props}
					/>
				</AnimateIcon>
			);
		}

		const animationToUse = animationProp ?? parentAnimation;
		const loopToUse = parentLoop;
		const loopDelayToUse = parentLoopDelay;

		return (
			<AnimateIconContext.Provider
				value={{
					controls,
					animation: animationToUse,
					loop: loopToUse,
					loopDelay: loopDelayToUse,
					active: parentActive,
					animate: parentAnimate,
					initialOnAnimateEnd: parentInitialOnAnimateEnd,
					delay: parentDelay,
					completeOnStop: parentCompleteOnStop,
				}}
			>
				<IconComponent
					size={size}
					className={cn(
						className,
						(animationToUse === "path" || animationToUse === "path-loop") &&
							pathClassName,
					)}
					{...props}
				/>
			</AnimateIconContext.Provider>
		);
	}

	if (
		animate !== undefined ||
		animateOnHover !== undefined ||
		animateOnTap !== undefined ||
		animateOnView !== undefined ||
		animationProp !== undefined
	) {
		return (
			<AnimateIcon
				animate={animate}
				animateOnHover={animateOnHover}
				animateOnTap={animateOnTap}
				animateOnView={animateOnView}
				animateOnViewMargin={animateOnViewMargin}
				animateOnViewOnce={animateOnViewOnce}
				animation={animationProp}
				loop={loop}
				loopDelay={loopDelay}
				delay={delay}
				completeOnStop={completeOnStop}
				asChild
			>
				<IconComponent
					size={size}
					className={cn(
						className,
						(animationProp === "path" || animationProp === "path-loop") &&
							pathClassName,
					)}
					{...props}
				/>
			</AnimateIcon>
		);
	}

	return (
		<IconComponent
			size={size}
			className={cn(
				className,
				(animationProp === "path" || animationProp === "path-loop") &&
					pathClassName,
			)}
			{...props}
		/>
	);
}

function resolveVariants<
	V extends { default: T; [key: string]: T },
	T extends Record<string, Variants>,
>(animationType: string, animations: V): T {
	let result: T;

	if (animationType in staticAnimations) {
		const variant = staticAnimations[animationType as StaticAnimations];
		result = {} as T;
		for (const key in animations.default) {
			if (
				(animationType === "path" || animationType === "path-loop") &&
				key.includes("group")
			)
				continue;
			result[key] = variant as T[Extract<keyof T, string>];
		}
	} else {
		result = (animations[animationType as keyof V] as T) ?? animations.default;
	}

	return result;
}

function useIconVariants<
	V extends { default: T; [key: string]: T },
	T extends Record<string, Variants>,
>(animations: V): T {
	const { animation: animationType } = useAnimateIconContext();

	return React.useMemo(
		() => resolveVariants(animationType, animations),
		[animationType, animations],
	);
}

export {
	AnimateIcon,
	type AnimateIconContextValue,
	type AnimateIconProps,
	type IconProps,
	IconWrapper,
	type IconWrapperProps,
	pathClassName,
	staticAnimations,
	useAnimateIconContext,
	useIconVariants,
};
