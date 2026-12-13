import { ChevronDown } from 'lucide-react';
import { Landmark } from './RouteSketch.jsx';
import './event-reference.css';

export default function EventReference({ event, lang, expanded, onClick }) {
  const { record } = event;
  const text = (zh, en) => lang === 'en' ? en : zh;
  return <button type="button" className="event-reference" onClick={onClick} aria-expanded={expanded}
    style={{ '--reference': event.style.color }}>
    <Landmark year={event.id} />
    <img src={event.attachments[0].url} alt={record.caption} loading="lazy" />
    <span><b>{event.name}</b><small>{record.date} · {record.caption}</small></span>
    <span>{expanded ? text('收起', 'Close') : text('照片标注', 'Notes')}<ChevronDown size={16}/></span>
  </button>;
}
