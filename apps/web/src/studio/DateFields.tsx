import { monthNames, validDate, type DateLayout, type PostDate } from "@gp/core";
import { Seg, Toggle } from "../components/ui";

export function DateFields({dates, change}: {dates: DateLayout; change: (dates: DateLayout) => void}) {
  const {items, mode} = dates;
  const patch = (i: number, values: Partial<PostDate>) => change({...dates, items: items.map((d,k) => i === k ? {...d,...values} : d)});
  return <div className="offer-dates">
    {items.length === 2 && <Seg value={mode} options={[["range","Диапазон"],["list","Отдельные даты"]]} onChange={mode => change({...dates, mode})} />}
    {items.map((date,i) => <div key={i} className="offer-date">
      <input type="text" inputMode="numeric" maxLength={2} placeholder="ДД" aria-label={`Число · дата ${i+1}`}
        aria-invalid={!validDate(date)} value={date.day} onChange={e => patch(i,{day:e.target.value.replace(/\D/g,"")})} />
      <select aria-label={`Месяц · дата ${i+1}`} value={date.month} onChange={e => patch(i,{month:+e.target.value})}>
        {monthNames.ru.map((name,k) => <option key={name} value={k+1}>{name}</option>)}
      </select>
      {items.length > 1 && <button className="btn ghost" aria-label={`Удалить дату ${i+1}`} title="Удалить дату"
        onClick={() => change({...dates, items:items.filter((_,k) => i !== k)})}>×</button>}
    </div>)}
    {items.length < 4 && <button className="btn" onClick={() => change({...dates, mode:items.length === 1 ? "range" : "list",
      items:[...items, {day:"",month:items[items.length-1].month}]})}>+ Добавить дату</button>}
    <Toggle label="Даты справа внизу" hint="Только для широкого формата"
      checked={!!dates.wideRight} onChange={wideRight => change({...dates, wideRight})} />
    <small className="ff-hint">В английской версии месяцы переведутся автоматически.</small>
  </div>;
}
