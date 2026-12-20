import { Check, ChevronsUpDown, Layers, Power, Search, X } from "lucide-react";
import {
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { labelOf } from "~/generate/profile";
import { modelIds, type Provider } from "~/generate/providers";

interface PickerProps {
  label: string;
  providers: readonly Provider[];
  current: Provider | undefined;
  override: string;
  disabled: boolean;
  select: (provider: string, model: string) => void;
}

export function ModelPicker(props: PickerProps) {
  const { label, current, override, disabled } = props;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      (trigger.current?.contains(target) || panel.current?.contains(target));
    function onEscape(event: KeyboardEvent) {
      if (
        event.key === "Escape" &&
        !event.isComposing &&
        inside(event.target)
      ) {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    }
    // Collapsing on pointerdown would move the next role before its click.
    function dismiss(event: MouseEvent) {
      if (!inside(event.target)) setOpen(false);
    }
    document.addEventListener("click", dismiss, true);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("click", dismiss, true);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open]);
  const title = current ? override || current.model || "Server default" : "Off";
  const subtitle = current
    ? labelOf(current) + (current.model && !override ? " · Default" : "")
    : "";
  return (
    <>
      <button
        type="button"
        className="model-picker"
        aria-label={`${label} model, ${title}${subtitle ? `, ${subtitle}` : ""}`}
        title={title}
        ref={trigger}
        aria-controls={open ? id : undefined}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <span>
          <strong>{title}</strong>
          {current && <small>{subtitle}</small>}
        </span>
        <ChevronsUpDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <ModelMenu
          {...props}
          panel={panel}
          id={id}
          close={() => {
            setOpen(false);
            trigger.current?.focus();
          }}
        />
      )}
    </>
  );
}

function ModelMenu({
  panel,
  id,
  label,
  providers,
  current,
  override,
  select,
  close,
}: PickerProps & {
  panel: RefObject<HTMLElement | null>;
  id: string;
  close: () => void;
}) {
  const search = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState(current?.name ?? "");
  const [query, setQuery] = useState("");
  // The rail starts with All providers, then one button per connection.
  const sourceIndex = providers.findIndex((p) => p.name === source) + 1;
  useLayoutEffect(() => {
    search.current?.focus({ preventScroll: true });
    panel.current
      ?.querySelectorAll(".model-sources button")
      [sourceIndex]?.scrollIntoView({ block: "nearest", inline: "nearest" });
    panel.current?.scrollIntoView({ block: "nearest" });
  }, [panel, sourceIndex]);
  const term = query.trim().toLowerCase();
  const visible = providers.flatMap((provider) => {
    if (source && source !== provider.name) return [];
    const ids = modelIds(provider).filter((id) =>
      `${labelOf(provider)} ${id || "Server default"}`
        .toLowerCase()
        .includes(term),
    );
    return ids.length ? [{ provider, ids }] : [];
  });
  function choose(provider: string, model: string) {
    const source = providers.find((p) => p.name === provider);
    select(provider, model === source?.model ? "" : model);
    close();
  }
  function browse(name: string) {
    setSource(name);
    if (name === source) search.current?.focus();
  }
  return (
    <section
      className="model-menu"
      ref={panel}
      id={id}
      tabIndex={-1}
      aria-label={`${label} model`}
    >
      <div className="model-browser">
        <div className="model-sources">
          <button
            type="button"
            aria-pressed={!source}
            onClick={() => browse("")}
          >
            <Layers size={15} aria-hidden="true" />
            All providers
          </button>
          {providers.map((p) => (
            <button
              key={p.name}
              type="button"
              aria-pressed={source === p.name}
              onClick={() => browse(p.name)}
            >
              <span>{labelOf(p)}</span>
              <small>{modelIds(p).length}</small>
            </button>
          ))}
        </div>
        <div className="model-options">
          <div className="model-search">
            <Search size={17} aria-hidden="true" />
            <input
              ref={search}
              type="text"
              placeholder="Search…"
              aria-label="Search models"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  const first = visible[0];
                  if (first && first.ids[0] !== undefined)
                    choose(first.provider.name, first.ids[0]);
                }
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  panel.current
                    ?.querySelector<HTMLButtonElement>(".model-results button")
                    ?.focus();
                }
              }}
            />
            <button
              type="button"
              aria-pressed={!current}
              onClick={() => choose("", "")}
            >
              <Power size={15} aria-hidden="true" />
              Off{!current && <Check size={15} aria-hidden="true" />}
            </button>

            <button
              type="button"
              className="dialog-close"
              aria-label="Close model picker"
              onClick={close}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="model-results" key={source}>
            {visible.length === 0 && <output>No matching models.</output>}
            {visible.map(({ provider, ids }) => (
              <div key={provider.name}>
                <h4>{labelOf(provider)}</h4>
                {ids.map((value) => {
                  const checked =
                    current?.name === provider.name &&
                    value === (override || current.model || "");
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => choose(provider.name, value)}
                      onKeyDown={(e) => {
                        if (e.key !== "ArrowDown" && e.key !== "ArrowUp")
                          return;
                        e.preventDefault();
                        const buttons = [
                          ...(panel.current?.querySelectorAll<HTMLButtonElement>(
                            ".model-results button",
                          ) ?? []),
                        ];
                        const next =
                          buttons.indexOf(e.currentTarget) +
                          (e.key === "ArrowUp" ? -1 : 1);
                        if (next < 0) search.current?.focus();
                        else buttons[next]?.focus();
                      }}
                    >
                      <span>{value || "Server default"}</span>
                      {value && value === provider.model && (
                        <small>Default</small>
                      )}
                      {checked && <Check size={16} aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
