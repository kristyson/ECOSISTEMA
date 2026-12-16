export const visitOffers=[
 {id:'public',title:'Visita de Grupos – Rede Pública',period:'Durante o ano',price:0,min:10,max:40},
 {id:'private',title:'Visita de Grupos – Rede Privada',period:'Durante o ano',price:1000,min:10,max:40},
 {id:'unicap',title:'Visita de Grupos – UNICAP/Liceu',period:'Durante o ano',price:0,min:10,max:40},
 {id:'holiday',title:'Oficina Férias no Museu da UNICAP',period:'Janeiro e julho',price:20000,min:1,max:20},
];
export function earliestVisitDate(now=new Date()){
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const result=new Date(day+'T12:00:00Z');result.setUTCDate(result.getUTCDate()+5);return result.toISOString().slice(0,10);
}
export function validateVisit(value:any,now=new Date()){
 const offer=visitOffers.find(x=>x.id===value?.offer);
 if(!offer)throw Error('Selecione uma atividade válida.');
 const count=value.participants;
 if(!Number.isInteger(count)||count<offer.min||count>offer.max)throw Error(`Informe de ${offer.min} a ${offer.max} participantes.`);
 const date=value.date;
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date+'T12:00:00Z'))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date)throw Error('Informe uma data válida.');
 if(date<earliestVisitDate(now))throw Error('Solicite com pelo menos 5 dias de antecedência.');
 if(offer.id==='holiday'&&!['01','07'].includes(date.slice(5,7)))throw Error('A oficina de férias acontece em janeiro e julho.');
 const institution=typeof value.institution==='string'?value.institution.trim():'';
 if(!institution||institution.length>160)throw Error('Informe a instituição ou grupo (até 160 caracteres).');
 const time=typeof value.time==='string'?value.time:'';
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error('Informe o horário desejado.');
 return {offer,count,date,institution,time,total:offer.price*count};
}
