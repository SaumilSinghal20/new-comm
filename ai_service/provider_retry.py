"""Bounded provider retries; never retry authentication or permanent quota failures."""
import json
import math
import random
import re
import time
from email.utils import parsedate_to_datetime
from urllib.error import HTTPError

RETRYABLE = {429, 500, 502, 503, 504}

def retry_hint(error):
    """Return (delay, permanent_quota) without exposing the provider error body."""
    delays=[]
    value=error.headers.get('Retry-After') if error.headers else None
    if value:
        try: delays.append(float(value))
        except ValueError:
            try: delays.append(parsedate_to_datetime(value).timestamp()-time.time())
            except (ValueError, TypeError, OverflowError): pass
    try:
        payload=json.loads(error.read(65536))
        detail=payload.get('error',{})
        if not isinstance(detail,dict): detail={}
    except (ValueError, AttributeError, TypeError): detail={}
    code=str(detail.get('code','')).lower()
    message=str(detail.get('message','')).lower()
    # Groq sometimes states the wait only in the message ("try again in
    # 8.5s" / "try again in 1m30s") instead of a Retry-After header.
    match=re.search(r'try again in (?:(\d+(?:\.\d+)?)m)?(\d+(?:\.\d+)?)s',message)
    if match: delays.append(float(match.group(1) or 0)*60+float(match.group(2)))
    permanent=code in {'insufficient_quota','billing_hard_limit_reached'} or any(term in message for term in ['per day','per_day','perday','daily quota','daily limit','tokens per day','requests per day'])
    details=detail.get('details',[])
    for item in details if isinstance(details,list) else []:
        if not isinstance(item,dict): continue
        if str(item.get('@type','')).endswith('RetryInfo'):
            try: delays.append(float(str(item.get('retryDelay','')).removesuffix('s')))
            except ValueError: pass
        for violation in item.get('violations',[]) if isinstance(item.get('violations'),list) else []:
            if not isinstance(violation,dict): continue
            identifier=str(violation.get('quotaId','')).lower()
            if 'perday' in identifier or str(violation.get('quotaValue',''))=='0': permanent=True
    finite=[max(0,d) for d in delays if math.isfinite(d)]
    return (max(finite) if finite else None),permanent

def open_with_retry(opener, request, *, timeout=60, budget=85, max_attempts=3, max_wait=20):
    deadline=time.monotonic()+budget
    waited=0
    for attempt in range(max_attempts):
        remaining=deadline-time.monotonic()
        if remaining<=0: raise TimeoutError('Provider request time budget exhausted')
        try:
            return opener(request, timeout=min(timeout, remaining))
        except HTTPError as error:
            if error.code not in RETRYABLE: raise
            delay,permanent=retry_hint(error)
            # Safe metadata only, for the caller's user-facing message.
            error.daily_quota=permanent
            error.retry_seconds=delay
            if permanent or attempt==max_attempts-1: raise
            wait=(delay if delay is not None else 2*(2**attempt))+random.uniform(0,0.5)
            # A long requested delay is not shortened: let the caller fall back instead.
            if wait>max_wait-waited or wait+1>=deadline-time.monotonic(): raise
            error.close()
            time.sleep(wait)
            waited+=wait
