"""Create a reader through a running local Perigee server."""
import argparse
import http.client
import json
import sys
from getpass import getpass

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--dev', action='store_true', help='Use the npm run dev server')
dev = parser.parse_args().dev
port = 4318 if dev else 4317
headers = {'Content-Type': 'application/json',
           'Origin': 'http://localhost:5173' if dev else 'http://localhost:4317'}


def post(path, **fields):
    connection = http.client.HTTPConnection('127.0.0.1', port, timeout=10)
    try:
        connection.request('POST', '/api/v1/' + path, json.dumps(fields), headers)
        response = connection.getresponse()
        body = response.read()
        if response.status >= 400:
            raise SystemExit(json.loads(body).get('message', 'Request failed'))
        return response.getheader('Set-Cookie')
    finally:
        connection.close()


def main():
    if not sys.stdin.isatty():
        raise SystemExit('Run this command in an interactive terminal.')
    admin = input('Administrator username: ').strip()
    username = input('New reader username: ').strip()
    password = getpass('New reader password (12–256 characters): ')
    if password != getpass('Confirm new password: '):
        raise SystemExit('Passwords did not match.')
    cookie = post('sessions', username=admin, password=getpass('Administrator password: '))
    if not cookie:
        raise SystemExit('The server did not return a session.')
    headers['Cookie'] = cookie.split(';', 1)[0]
    try:
        post('admin/readers', username=username, password=password)
        print('Reader created. Sign in with the new username and password.')
    finally:
        post('logout')


if __name__ == '__main__':
    try:
        main()
    except (OSError, http.client.HTTPException, ValueError):
        raise SystemExit('Check that Perigee is running. Use --dev for npm run dev.')
