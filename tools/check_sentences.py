"""Validate sentences.json: JSON shape, known sound keys, focus words present in the sentence and in cmu.txt."""
import json,re,sys
KEYS={'th','dh','v','i','ee','z','sh','ch','r','end','se','st'}
cmu={l.split(' ',1)[0].replace("'","") for l in open('cmu.txt')}
j=json.load(open('sentences.json'))
assert re.fullmatch(r'\d{4}-\d{2}-\d{2}',j['date']),'date'
S=j['sentences'];assert 8<=len(S)<=20,'need 8-20 sentences'
bad=[]
for x in S:
    toks=[re.sub(r"[^a-z]","",w.lower()) for w in x['t'].split()]
    for w,v in x['f'].items():
        k=re.sub(r"[^a-z]","",w.lower())
        if v[1] not in KEYS: bad.append(f'{w}: unknown sound {v[1]}')
        if k not in toks: bad.append(f'{w}: not in sentence "{x["t"]}"')
        if k not in cmu: bad.append(f'{w}: not in cmu.txt')
    for t in toks:
        if t and t not in cmu: bad.append(f'{t}: word in sentence not in cmu.txt')
print('\n'.join(bad) or f'OK: {len(S)} sentences, {sum(len(x["f"]) for x in S)} focus words')
sys.exit(1 if bad else 0)
