# Deploy to Heroku
Needs Git, Node.js 24, the Heroku CLI and `psql`. Dynos and Postgres are paid.
Run in the project folder, replacing APP, the email and the password.

    npm install            # creates package-lock.json
    git init && git add . && git commit -m "EduCMS"
    heroku login
    heroku create APP
    heroku addons:create heroku-postgresql:essential-0 -a APP
    heroku addons:wait -a APP
    heroku config:set NODE_ENV=production JWT_SECRET=$(node -p "require('crypto').randomBytes(32).toString('hex')") -a APP
    git push heroku HEAD:main
    heroku pg:psql -a APP -f db/schema.sql        # once only
    heroku run -a APP -e "ADMIN_EMAIL=you@example.com;ADMIN_PASSWORD=a-long-password" -- node server/admin.js
    heroku open -a APP

If something fails: `heroku logs --tail -a APP`
