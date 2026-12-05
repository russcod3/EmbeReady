'use strict';

const MANILA_OFFSET=8*60*60*1000;
const DAY=24*60*60*1000;
const reportScope=`FROM reports r JOIN hazards h ON h.id=r.hazard_id JOIN barangays b ON b.id=h.barangay_id
    WHERE r.honeypot_triggered=0 AND h.is_demo=0
    AND NOT EXISTS(SELECT 1 FROM review_demo_hazards demo WHERE demo.hazard_id=h.id)`;

function reportWindow(period, now=new Date()) {
    if(!['daily','weekly','monthly'].includes(period))throw new RangeError('Invalid analytics period.');
    const local=new Date(now.getTime()+MANILA_OFFSET);
    const day=Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate());
    const start=day-89*DAY;
    const points=[];
    if(period==='monthly'){
        const first=new Date(start);
        for(let month=first.getUTCMonth();;month++){
            const value=Date.UTC(first.getUTCFullYear(),month,1);
            if(value>day)break;
            points.push({key:new Date(value).toISOString().slice(0,7),count:0});
        }
    }else{
        const step=period==='weekly'?7*DAY:DAY;
        for(let value=start;value<=day;value+=step){
            points.push({key:new Date(value).toISOString().slice(0,10),
                ...(period==='weekly'?{end_key:new Date(Math.min(value+6*DAY,day)).toISOString().slice(0,10)}:{}),count:0});
        }
    }
    return {period,time_zone:'Asia/Manila',start:new Date(start-MANILA_OFFSET).toISOString(),end:now.toISOString(),points};
}

function readOverview(db, period, {now=new Date(),photoAvailable=()=>true}={}) {
    const window=reportWindow(period,now);
    const buckets=db.prepare(`SELECT date(r.created_at,'+8 hours') AS key,COUNT(*) AS count
        ${reportScope} AND julianday(r.created_at)>=julianday(?) AND julianday(r.created_at)<=julianday(?)
        GROUP BY key`).all(window.start,window.end);
    const byKey=new Map(window.points.map(point=>[point.key,point]));
    const first=Date.parse(window.start)+MANILA_OFFSET;
    for(const row of buckets){
        const point=period==='weekly'?window.points[Math.floor((Date.parse(row.key+'T00:00:00Z')-first)/(7*DAY))]:byKey.get(period==='monthly'?row.key.slice(0,7):row.key);
        if(point)point.count+=row.count;
    }
    window.total=window.points.reduce((sum,point)=>sum+point.count,0);
    const candidates=db.prepare(`SELECT h.id,h.title,h.photo_url,b.name AS barangay,r.ref_number,r.created_at AS submitted_at
        ${reportScope} AND h.photo_url LIKE '/uploads/user/%' AND julianday(r.created_at)<=julianday(?)
        ORDER BY julianday(r.created_at) DESC,r.id DESC`).all(window.end);
    const seen=new Set(),recent=[];
    for(const row of candidates){
        if(seen.has(row.id)||!photoAvailable(row.photo_url))continue;
        seen.add(row.id);recent.push(row);if(recent.length===6)break;
    }
    return {...window,recent_uploads:recent};
}

module.exports={readOverview,reportWindow};
