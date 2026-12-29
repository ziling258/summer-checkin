import { useSyncExternalStore } from "react";

/** 永不触发的订阅：挂载状态本身不会在运行期变化（首帧之后一直是 true） */
function subscribeNever(): () => void {
  return () => { };
}

const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

/**
 * 返回「当前是否已在客户端挂载完成」。
 *
 * 用途：需要 `document` / `window` / Portal 容器的渲染，必须等客户端才有。
 *
 * 为什么不用 `const [m, setM] = useState(false); useEffect(() => setM(true), [])`：
 * 那会在挂载后额外触发一次渲染（多一帧），而且在严格模式下会跑两遍 effect；
 * `useSyncExternalStore` 在 hydration 提交阶段就返回正确值，只有一次渲染，
 * 也不会触发 react-hooks/set-state-in-effect。
 */
export function useMounted(): boolean {
  return useSyncExternalStore(subscribeNever, getClientSnapshot, getServerSnapshot);
}
