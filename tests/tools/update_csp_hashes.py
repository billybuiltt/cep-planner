"""Recompute the CSP sha256 hashes in index.html after editing its inline <style> or <script>.
Usage: python3 tests/tools/update_csp_hashes.py index.html write   (omit "write" to only print)
The tests check that the hashes match, so a forgotten update fails CI instead of breaking the live page."""
import re,hashlib,base64,sys
p=sys.argv[1];s=open(p).read()
h=lambda t:"sha256-"+base64.b64encode(hashlib.sha256(t.encode()).digest()).decode()
st=re.search(r'<style>(.*?)</style>',s,re.S).group(1);sc=re.search(r'<script>(.*?)</script>',s,re.S).group(1)
print("style",h(st));print("script",h(sc))
if len(sys.argv)>2:
    s=re.sub(r"script-src https://cdnjs.cloudflare.com 'sha256-[^']+'",f"script-src https://cdnjs.cloudflare.com '{h(sc)}'",s)
    s=re.sub(r"style-src 'sha256-[^']+'",f"style-src '{h(st)}'",s);open(p,'w').write(s);print("updated")
