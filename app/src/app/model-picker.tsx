import { Check, ChevronsUpDown, Layers, Power, Search, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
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
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <span>
          <strong>{title}</strong>
          {current && <small>{subtitle}</small>}
        </span>
        <ChevronsUpDown size={16} aria-hidden="true" />
      </button>
      {open && <ModelMenu {...props} close={() => setOpen(false)} />}
    </>
  );
}

function ModelMenu({
  label,
  providers,
  current,
  override,
  select,
  close,
}: PickerProps & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const id = useId();
  const [source, setSource] = useState(current?.name ?? "");
  const [query, setQuery] = useState("");
  useLayoutEffect(() => {
    const el = dialog.current;
    el?.showModal();
    search.current?.focus();
    return () => el?.close();
  }, []);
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
    setQuery("");
    search.current?.focus();
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      className="model-menu"
      closedby="any"
      onCancel={close}
    >
      <header>
        <h3 id={id}>{label} model</h3>
        <button
          className="dialog-close"
          aria-label="Close"
          type="button"
          onClick={close}
        >
          <X size={18} />
        </button>
      </header>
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
              placeholder="Search models…"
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
                  dialog.current
                    ?.querySelector<HTMLButtonElement>(".model-results button")
                    ?.focus();
                }
              }}
            />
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
                          ...(dialog.current?.querySelectorAll<HTMLButtonElement>(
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
      <footer>
        <button
          type="button"
          aria-pressed={!current}
          onClick={() => choose("", "")}
        >
          <Power size={15} aria-hidden="true" />
          Off{!current && <Check size={15} aria-hidden="true" />}
        </button>
      </footer>
    </dialog>
  );
}
