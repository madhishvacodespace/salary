const fs = require('fs');
const path = require('path');
const file = path.join('dist','client','assets','index-D9cHwhrl.js');
const text = fs.readFileSync(file,'utf8');
const regex = /["'`]([^"'`]*assets\/(?:bro|logo)[^"'`]*)["'`]/g;
let m;
while((m=regex.exec(text))){
  console.log(m[1]);
}
