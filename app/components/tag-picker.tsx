"use client";

import { useId, useState } from "react";

export type TagOption = { id: string; name: string };

export function TagPicker({
  nameId = "product_tag_id",
  nameNew = "product_tag",
  tags,
  selectedId = "",
  titleInputName,
  label = "자주 쓰는 태그",
  placeholder = "새 태그 이름",
}: {
  nameId?: string;
  nameNew?: string;
  tags: TagOption[];
  selectedId?: string;
  titleInputName?: string;
  label?: string;
  placeholder?: string;
}) {
  const uid = useId();
  const [picked, setPicked] = useState(selectedId);
  const [typed, setTyped] = useState("");

  function applyTitle(name: string) {
    if (!titleInputName || !name) return;
    const form = document.getElementById(uid)?.closest("form");
    const title = form?.querySelector<HTMLInputElement>(`[name="${titleInputName}"]`);
    if (title && !title.value.trim()) title.value = name;
  }

  return (
    <div className="tag-picker" id={uid}>
      <p className="tag-picker-label">{label}</p>
      {tags.length === 0 ? (
        <p className="muted">등록된 태그가 없습니다. 아래에 새 이름을 치거나 설정에서 미리 만들어 두세요.</p>
      ) : (
        <div className="chip-row" role="list">
          {tags.map((t) => {
            const on = !typed && picked === t.id;
            return (
              <button
                key={t.id}
                type="button"
                className={on ? "chip chip-on" : "chip"}
                onClick={() => {
                  setTyped("");
                  setPicked(t.id);
                  applyTitle(t.name);
                }}
              >
                {t.name}
              </button>
            );
          })}
        </div>
      )}
      <input type="hidden" name={nameId} value={typed ? "" : picked} />
      <label>
        새로 입력
        <input
          name={nameNew}
          type="text"
          maxLength={40}
          placeholder={placeholder}
          value={typed}
          onChange={(e) => {
            const v = e.target.value;
            setTyped(v);
            if (v.trim()) applyTitle(v.trim());
          }}
        />
      </label>
    </div>
  );
}
