export const importHeaders=['codigo','nome','categoria','preco','custo','estoque_inicial','estoque_minimo','ativo','descricao'];
export function parseCsv(input:string):string[][]{
  let source=input.replace(/^\uFEFF/,'');
  if(/^sep=[;,\t]\r?\n/i.test(source))source=source.replace(/^sep=[;,\t]\r?\n/i,'');
  let quoted=false,first='';for(let i=0;i<source.length;i++){const c=source[i];if(c==='"')quoted=!quoted;if(!quoted&&(c==='\n'||c==='\r'))break;first+=c;}
  const counts=(delimiter:string)=>{let q=false,n=0;for(let i=0;i<first.length;i++){if(first[i]==='"')q=!q;else if(!q&&first[i]===delimiter)n++;}return n;};
  const delimiter=[';',',','\t'].sort((a,b)=>counts(b)-counts(a))[0];
  const rows:string[][]=[];let row:string[]=[],value='',inQuotes=false,afterQuote=false;
  for(let i=0;i<source.length;i++){
    const c=source[i];
    if(inQuotes){if(c==='"'){if(source[i+1]==='"'){value+='"';i++;}else{inQuotes=false;afterQuote=true;}}else value+=c;continue;}
    if(c==='"'){if(value||afterQuote)throw Error('Aspas inválidas no CSV.');inQuotes=true;continue;}
    if(c===delimiter){row.push(value);value='';afterQuote=false;continue;}
    if(c==='\n'||c==='\r'){if(c==='\r'&&source[i+1]==='\n')i++;row.push(value);rows.push(row);row=[];value='';afterQuote=false;continue;}
    if(afterQuote&&!/\s/.test(c))throw Error('Conteúdo inválido após aspas no CSV.');
    if(!afterQuote)value+=c;
  }
  if(inQuotes)throw Error('O CSV contém aspas não fechadas.');
  if(row.length||value||afterQuote){row.push(value);rows.push(row);}return rows;
}
export function csvText(rows:unknown[][]){return '\uFEFF'+rows.map(row=>row.map(value=>{
  if(typeof value==='number'){if(!Number.isFinite(value))return '""';return '"'+String(value).replace('.',',')+'"';}
  let s=String(value??'');if(/^[\s]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
}).join(';')).join('\r\n');}
function currency(value:unknown,label:string){
  let n:number;
  if(typeof value==='number')n=value;
  else{let s=String(value??'').trim().replace(/^R\$\s*/,'').replace(/\s/g,'');
    if(s.includes(',')){if(!/^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/.test(s))throw Error(`${label}: use reais, por exemplo 29,90.`);s=s.replace(/\./g,'').replace(',','.');}
    else if(!/^\d+(?:\.\d{1,2})?$/.test(s))throw Error(`${label}: use reais, por exemplo 29,90.`);
    n=Number(s);
  }
  if(!Number.isFinite(n)||n<0||n>1000000||Math.abs(n*100-Math.round(n*100))>.00001)throw Error(`${label}: valor inválido ou mais de duas casas decimais.`);return Math.round(n*100);
}
function whole(value:unknown,label:string,optional=false){if(optional&&(value===null||value===undefined||String(value).trim()===''))return 0;const s=String(value??'').trim();if(!/^\d+$/.test(s)||Number(s)>999999)throw Error(`${label}: informe um inteiro entre 0 e 999999.`);return Number(s);}
export function normalizeImport(matrix:unknown[][]){
  if(matrix.length<2)throw Error('O arquivo precisa de cabeçalho e ao menos um produto.');
  const normalize=(v:unknown)=>String(v??'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,'_');
  const aliases:Record<string,string>={sku:'codigo',codigo_do_produto:'codigo',produto:'nome',preco_de_venda:'preco',custo_unitario:'custo',situacao:'ativo'};
  const headers=matrix[0].map(v=>{const key=normalize(v);return aliases[key]||key;});
  for(const key of ['codigo','nome','categoria','preco','custo','estoque_minimo','ativo'])if(!headers.includes(key))throw Error(`Coluna obrigatória ausente: ${key}. Baixe o modelo.`);
  if(new Set(headers.filter(Boolean)).size!==headers.filter(Boolean).length)throw Error('Há cabeçalhos repetidos.');
  const extra=headers.filter(x=>x&&!importHeaders.includes(x)),errors:string[]=[],rows:Record<string,unknown>[]=[];
  for(let i=1;i<matrix.length;i++){
    const cells=matrix[i];if(cells.every(c=>c===null||c===undefined||String(c).trim()===''))continue;
    try{
      if(rows.length>=200)throw Error('O limite é de 200 produtos por arquivo.');
      const get=(key:string)=>cells[headers.indexOf(key)]??'';
      const sku=get('codigo');if(typeof sku==='number')throw Error('Formate o código como texto no Excel para preservar zeros iniciais.');
      const active=normalize(get('ativo'));if(!['1','0','sim','nao','ativo','inativo','true','false'].includes(active))throw Error('Ativo: use 1 ou 0.');
      rows.push({source_line:i+1,sku:String(sku).trim(),name:String(get('nome')).trim(),category:String(get('categoria')).trim(),price_cents:currency(get('preco'),'Preço'),cost_cents:currency(get('custo'),'Custo'),initial_stock:whole(get('estoque_inicial'),'Estoque inicial',true),min_stock:whole(get('estoque_minimo'),'Estoque mínimo'),active:['1','sim','ativo','true'].includes(active)?1:0,description:String(get('descricao')).trim()});
    }catch(e){errors.push(`Linha ${i+1}: ${(e as Error).message}`);}
  }
  if(!rows.length&&!errors.length)throw Error('Nenhum produto encontrado.');
  return{rows,errors,extra};
}
