// Example adapter for this repository. Exercise the actual public review API.
export default function createStep(api) {
  const review = api.createReview({
    name:'normalize', names:['keep','lower','trim','both'],
    rows:[
      {args:['Case'],outputs:['Case','case','Case','case']},
      {args:[' x '],outputs:[' x ',' x ','x','x']}
    ]
  });
  return ({answers},action) => {
    const last = answers.slice();
    if (action === 'undo') last.pop();
    else if (action === 'reset') last.length=0;
    else {
      const {row} = review.inspect(last);
      if (row >= 0) last.push({row, value:review.groups[row][action].value});
    }
    const {matches,depth,row}=review.inspect(last);
    return {answers:last,matches,depth,row,evidence:review.certificate(last).length};
  };
}
