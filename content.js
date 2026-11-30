// Content script helpers injected on demand by the side panel.
// Attached to globalThis.__cramAgent so repeated injections are idempotent.
(() => {
  if (globalThis.__cramAgent) return;

  function isVisible(el) {
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function labelFor(el) {
    if (el.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl && lbl.innerText.trim()) return lbl.innerText.trim();
    }
    const parentLbl = el.closest("label");
    if (parentLbl && parentLbl.innerText.trim()) return parentLbl.innerText.trim();
    return (
      el.getAttribute("aria-label") ||
      el.getAttribute("placeholder") ||
      el.innerText ||
      el.value ||
      el.name ||
      ""
    )
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 100);
  }

  function extractPage(maxControls = 60, maxTextChars = 4500) {
    const selectors =
      'input:not([type="hidden"]), textarea, select, button, a[href], [role="button"], [role="radio"], [role="checkbox"]';
    const rawEls = Array.from(document.querySelectorAll(selectors)).filter(isVisible);
    const controls = [];

    rawEls.slice(0, maxControls).forEach((el, idx) => {
      el.setAttribute("data-cram-id", String(idx));
      const tag = el.tagName.toLowerCase();
      const type = el.getAttribute("type") || el.getAttribute("role") || tag;
      const info = {
        id: idx,
        tag,
        type,
        label: labelFor(el),
      };
      if (tag === "select") {
        info.options = Array.from(el.options)
          .slice(0, 12)
          .map((o) => o.text.trim())
          .filter(Boolean);
      }
      if (type === "checkbox" || type === "radio") {
        info.checked = Boolean(el.checked);
      }
      controls.push(info);
    });

    const pageText = (document.body?.innerText || "")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, maxTextChars);

    return {
      title: document.title || "",
      url: window.location.href,
      text: pageText,
      controls,
    };
  }

  function setNativeValue(el, value) {
    const proto =
      el.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : el.tagName === "SELECT"
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) {
      desc.set.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function flashElement(el) {
    const prev = el.style.outline;
    el.style.outline = "2px solid #2563eb";
    setTimeout(() => {
      el.style.outline = prev;
    }, 900);
  }

  function executeActions(actions) {
    const log = [];
    for (const act of actions) {
      const kind = String(act.action || "").toLowerCase();
      if (kind === "scroll") {
        const dir = String(act.direction || "down").toLowerCase();
        window.scrollBy({ top: dir === "up" ? -500 : 500, behavior: "smooth" });
        log.push(`scroll(${dir})`);
        continue;
      }

      const el = document.querySelector(`[data-cram-id="${act.id}"]`);
      if (!el) {
        log.push(`skip #${act.id}: element not found`);
        continue;
      }
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      flashElement(el);

      if (kind === "click" || kind === "check") {
        el.click();
        log.push(`${kind}(#${act.id} "${labelFor(el).slice(0, 40)}")`);
      } else if (kind === "type") {
        el.focus();
        setNativeValue(el, String(act.value ?? ""));
        log.push(`type(#${act.id}, "${String(act.value ?? "").slice(0, 40)}")`);
      } else if (kind === "select") {
        const target = String(act.value ?? "").toLowerCase();
        if (el.tagName === "SELECT") {
          const match = Array.from(el.options).find(
            (o) => o.text.trim().toLowerCase() === target || o.value.toLowerCase() === target
          );
          if (match) {
            setNativeValue(el, match.value);
            log.push(`select(#${act.id}, "${match.text.trim()}")`);
          } else {
            log.push(`skip select #${act.id}: option "${act.value}" not found`);
          }
        }
      } else {
        log.push(`unknown action: ${kind}`);
      }
    }
    return log;
  }

  globalThis.__cramAgent = { extractPage, executeActions };
})();
