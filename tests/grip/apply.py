import json,sys,re
j=json.load(open(sys.argv[1])); p='d:/Owl/footage/footage_04_bodycam_horror_fps.html'
s=open(p,encoding='utf-8').read()
a=s.index('        this.grip = {'); b=s.index('        this.applyGrip();',a)
f=lambda v: '['+', '.join(str(x) for x in v)+']'
def fing(d): 
    return ', '.join(f"{k}: {f(v)}" for k,v in d.items())
R,L=j['R'],j['L']
new=f'''        this.grip = {{
          R: {{ wrist: {f(R['wrist'])}, rot: {f(R['rot'])}, knuckles: [0, -CA, SA], back: {f(R.get('back',[1,0,0]))} }},
          L: {{ wrist: {f(L['wrist'])}, rot: {f(L['rot'])}, knuckles: [0, -CA, SA], back: {f(L.get('back',[-0.7,0,-0.7]))} }},
          fingersR: {{ {fing(R['fingers'])} }},
          fingersL: {{ {fing(L['fingers'])} }}
        }};
'''
s=s[:a]+new+s[b:]
open(p,'w',encoding='utf-8',newline='').write(s)
print(new)
