type Row=Record<string,any>;
type Point={index:number;value:number};

/** Keep extrema in their original chronological order. This limits SVG size,
 * not the number of simulated/exported intervals or the visible time range. */
export function chartSeries(rows:Row[],series:Row[],pointLimit=1000){
  const limit=Math.max(4,Math.floor(pointLimit));
  let min=0,max=1;
  const data=series.map((item):Row&{points:Point[]}=>{
    const values=rows.map(row=>{const value=Number(row[item.key]);return Number.isFinite(value)?value:0;});
    for(const value of values){if(value<min)min=value;if(value>max)max=value;}
    const points:Point[]=[];
    if(values.length<=limit){for(let index=0;index<values.length;index++)points.push({index,value:values[index]});}
    else {
      points.push({index:0,value:values[0]});
      const buckets=Math.floor((limit-2)/2),width=(values.length-2)/buckets;
      for(let bucket=0;bucket<buckets;bucket++){
        const start=1+Math.floor(bucket*width),end=1+Math.floor((bucket+1)*width);
        let low=start,high=start;
        for(let index=start+1;index<end;index++){
          if(values[index]<values[low])low=index;
          if(values[index]>values[high])high=index;
        }
        for(const index of low===high?[low]:[low,high].sort((a,b)=>a-b))points.push({index,value:values[index]});
      }
      points.push({index:values.length-1,value:values.at(-1)!});
    }
    return {...item,points};
  });
  return {min,max,data,sampled:rows.length>limit,intervals:rows.length};
}
