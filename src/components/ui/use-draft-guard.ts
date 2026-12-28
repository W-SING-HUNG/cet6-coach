"use client";

import { useLayoutEffect } from "react";

const warning = "尚未提交的作答只在这一页里，离开后可能丢失。确定离开吗？";

/** 仅在有草稿时注册。常规刷新由浏览器提示，站内链接走 Next 路由前单独确认。 */
export function useDraftGuard(dirty: boolean, message = warning) {
  // 与本次界面更新同步，确保立即跳转或刷新也使用当前的草稿状态。
  useLayoutEffect(() => {
    if (!dirty) return;
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    function navigate(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 ||
          event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download") ||
          (link.target && link.target !== "_self") || link.origin !== location.origin ||
          (link.pathname === location.pathname && link.search === location.search)) return;
      if (!window.confirm(message)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", navigate, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", navigate, true);
    };
  }, [dirty, message]);
  return () => !dirty || window.confirm(message);
}
