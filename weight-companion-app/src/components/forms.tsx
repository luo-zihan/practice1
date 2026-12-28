import type { InputHTMLAttributes, ReactElement, ReactNode } from 'react';
import { cloneElement, isValidElement, useId, useState } from 'react';
import {
  cmToFtIn, displayToKg, ftInToCm, kgToDisplayWeight,
} from '../services/unitUtil';
import { CheckIcon } from './icons';
import './components.css';

export function FormField({ label, error, children, hint }: { label: string; error?: string; children: ReactNode | ((id: string) => ReactNode); hint?: string }) {
  const id = useId();
  const errorId = `${id}-error`;

  let content: ReactNode;
  if (typeof children === 'function') {
    content = children(id);
  } else if (isValidElement(children)) {
    const el = children as ReactElement<Record<string, unknown>>;
    content = cloneElement(el, {
      id: el.props.id ?? id,
      'aria-describedby': error ? errorId : el.props['aria-describedby'],
      'aria-invalid': error ? true : el.props['aria-invalid'],
    });
  } else {
    content = children;
  }

  return (
    <div className={`form-field ${error ? 'form-field--error' : ''}`}>
      <label className="form-field__label" htmlFor={id}>{label}</label>
      {content}
      {hint && !error && <div className="text-xs text-muted">{hint}</div>}
      {error && <div id={errorId} className="form-field__error" role="alert">{error}</div>}
    </div>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input className="form-control" {...props} />;
}

export function NumberInput({ value, onChange, step = 1, min, max, unit }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; unit?: string }) {
  const clamp = (v: number) => {
    let r = v;
    if (min !== undefined) r = Math.max(min, r);
    if (max !== undefined) r = Math.min(max, r);
    return r;
  };
  return (
    <div className="number-input">
      <button type="button" className="number-input__btn" aria-label="minus" onClick={() => onChange(clamp(Number((value - step).toFixed(2))))}>−</button>
      <div className="number-input__value">{value}{unit ? ` ${unit}` : ''}</div>
      <button type="button" className="number-input__btn" aria-label="plus" onClick={() => onChange(clamp(Number((value + step).toFixed(2))))}>＋</button>
    </div>
  );
}

/**
 * 身高輸入:公制單筆 cm、英制拆 ft/in 兩欄,對外一律回報換算後的 cm(或 undefined 代表尚未填完整)。
 * 內部用自己的文字緩衝區而非直接受控於外部 cm 值,避免換算取整造成輸入中途被覆寫。
 */
export function HeightField({ initialCm, unit, onChangeCm }: { initialCm?: number; unit: 'kg' | 'lb'; onChangeCm: (cm: number | undefined) => void }) {
  const initFtIn = initialCm ? cmToFtIn(initialCm) : null;
  const [cmStr, setCmStr] = useState(initialCm ? String(Math.round(initialCm)) : '');
  const [ftStr, setFtStr] = useState(initFtIn ? String(initFtIn.ft) : '');
  const [inStr, setInStr] = useState(initFtIn ? String(Math.round(initFtIn.in)) : '');

  const commitCm = (str: string) => {
    setCmStr(str);
    const cm = Number(str);
    onChangeCm(str.trim() && cm > 0 ? cm : undefined);
  };
  const commitFtIn = (ft: string, inch: string) => {
    const ftNum = Number(ft) || 0;
    const inNum = Number(inch) || 0;
    const cm = ftInToCm(ftNum, inNum);
    onChangeCm((ft.trim() || inch.trim()) && cm > 0 ? cm : undefined);
  };

  if (unit === 'kg') {
    return <TextInput type="number" inputMode="decimal" value={cmStr} onChange={(e) => commitCm(e.target.value)} />;
  }
  return (
    <div className="row">
      <TextInput type="number" inputMode="numeric" placeholder="ft" aria-label="ft" value={ftStr} onChange={(e) => { setFtStr(e.target.value); commitFtIn(e.target.value, inStr); }} />
      <TextInput type="number" inputMode="numeric" placeholder="in" aria-label="in" value={inStr} onChange={(e) => { setInStr(e.target.value); commitFtIn(ftStr, e.target.value); }} />
    </div>
  );
}

/**
 * 體重輸入:內部自帶文字緩衝區,對外一律回報換算後的 kg(或 undefined)。
 * 和 HeightField 同一個道理——父層在單位切換時要用 key={unit} 讓這個元件重新掛載,
 * 這樣顯示的文字才會用「目前已提交的 kg 值」重新換算,而不是把舊單位的數字誤當新單位解讀,
 * 否則切換公制/英制時,欄位裡的數字看起來沒變、但底層 kg 值其實整個跑掉(反覆換算資料漂移)。
 */
export function WeightField(props: InputHTMLAttributes<HTMLInputElement> & { initialKg?: number; unit: 'kg' | 'lb'; onChangeKg: (kg: number | undefined) => void }) {
  const { initialKg, unit, onChangeKg, ...rest } = props;
  const [str, setStr] = useState(initialKg != null ? kgToDisplayWeight(initialKg, unit).toFixed(1) : '');

  const commit = (v: string) => {
    setStr(v);
    const n = Number(v);
    onChangeKg(v.trim() && n > 0 ? displayToKg(n, unit) : undefined);
  };

  return <TextInput type="number" inputMode="decimal" {...rest} value={str} onChange={(e) => commit(e.target.value)} />;
}

export function DateTimeField({ value, onChange, type = 'datetime-local', label }: { value: string; onChange: (v: string) => void; type?: 'date' | 'time' | 'datetime-local'; label?: string }) {
  return <input className="form-control" type={type} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />;
}

export function SegmentedControl<T extends string>({ options, value, onChange, ariaLabel }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; ariaLabel: string }) {
  return (
    <div className="segmented" role="group" aria-label={ariaLabel}>
      {options.map((opt) => (
        <button key={opt.value} type="button" className="segmented__item" aria-pressed={value === opt.value} onClick={() => onChange(opt.value)}>
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function StepProgress({ current, total }: { current: number; total: number }) {
  return (
    <div className="step-progress" role="progressbar" aria-valuenow={current} aria-valuemin={1} aria-valuemax={total}>
      {Array.from({ length: total }).map((_, i) => (
        <div key={i} className={`step-progress__seg ${i < current ? 'step-progress__seg--done' : ''}`} />
      ))}
    </div>
  );
}

export function SettingRow({ label, desc, right }: { label: string; desc?: string; right: ReactNode }) {
  return (
    <div className="setting-row">
      <div>
        <div className="setting-row__label">{label}</div>
        {desc && <div className="setting-row__desc">{desc}</div>}
      </div>
      {right}
    </div>
  );
}

/**
 * 知情確認用 checkbox:整列可點擊,勾選狀態同時有圖示(CheckIcon)與文字樣式變化,不只靠顏色區分,
 * 觸控區含 padding 後達 44px 以上。刻意不用原生 <input type="checkbox">,避免不同瀏覽器/系統的勾選外觀差異過大。
 */
export function CheckboxRow({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} className="checkbox-row" onClick={() => onChange(!checked)}>
      <span className={`checkbox-row__box ${checked ? 'checkbox-row__box--checked' : ''}`} aria-hidden="true">
        {checked && <CheckIcon className="checkbox-row__icon" />}
      </span>
      <span className="checkbox-row__label">{label}</span>
    </button>
  );
}

export function ToggleRow({ label, desc, checked, onChange }: { label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <SettingRow
      label={label}
      desc={desc}
      right={
        <button type="button" className="toggle" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}>
          <span className="toggle__knob" />
        </button>
      }
    />
  );
}
