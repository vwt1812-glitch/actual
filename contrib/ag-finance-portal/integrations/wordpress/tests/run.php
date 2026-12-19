<?php
// Isolated PHP regression checks. Never load WordPress or a database here.
define('ABSPATH', '/synthetic/');
$GLOBALS['cache'] = [];
$GLOBALS['options'] = [];
$GLOBALS['calls'] = [];
$GLOBALS['shortcodes'] = [];
$GLOBALS['income'] = 123400;
class WP_Error {}
function add_action(...$args) {}
function add_shortcode($tag, $callback) { $GLOBALS['shortcodes'][$tag] = $callback; }
function shortcode_exists($tag) { return $tag === 'stadtrat_budget'; }
function get_transient($key) { return $GLOBALS['cache'][$key]['value'] ?? false; }
function set_transient($key, $value, $ttl) { $GLOBALS['cache'][$key] = ['value'=>$value,'ttl'=>$ttl]; }
function delete_transient($key) { unset($GLOBALS['cache'][$key]); }
function get_option($key, $default=false) { return $GLOBALS['options'][$key] ?? $default; }
function add_option($key, $value, ...$args) { if (isset($GLOBALS['options'][$key])) return false; $GLOBALS['options'][$key]=$value; return true; }
function delete_option($key) { unset($GLOBALS['options'][$key]); }
function wp_safe_remote_get($url, $args) { $GLOBALS['calls'][]=['url'=>$url,'args'=>$args]; return $GLOBALS['response']; }
function is_wp_error($value) { return $value instanceof WP_Error; }
function wp_remote_retrieve_response_code($value) { return $value['status']; }
function wp_remote_retrieve_body($value) { return $value['body']; }
function esc_html($value) { return htmlspecialchars((string)$value,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8'); }
function esc_attr($value) { return esc_html($value); }
function esc_url($value) { return esc_html($value); }
function wp_date($format, $timestamp=null, $timezone=null) { if ($format === 'Y') { $GLOBALS['year_timezone']=$timezone ? $timezone->getName() : null; return $GLOBALS['year'] ?? '2026'; } return gmdate($format,$timestamp ?? 1790000000); }
function wp_unique_id($prefix) { static $count=0; return $prefix . ++$count; }
function get_permalink() { return 'https://example.invalid/transparenz/'; }
function selected($one,$two) { if ((string)$one === (string)$two) echo 'selected="selected"'; }
function plugins_url($path,$file) { return 'https://example.invalid/plugin/'.$path; }
function wp_enqueue_style(...$args) { $GLOBALS['style']=$args; }
function stp_budget() { return ['entschaedigung'=>$GLOBALS['income']]; }
require dirname(__DIR__).'/ag-budget-transparency/ag-budget-transparency.php';

function fixture() {
    return ['schemaVersion'=>1,'year'=>2026,'name'=>'PIRATEN & Humanisten e.V.','monthlyCents'=>100000,
        'creditedCents'=>800000,'spentCents'=>400000,'reservedCents'=>10000,'balanceCents'=>400000,'availableCents'=>390000,
        'categories'=>[['label'=>'Öffentlichkeitsarbeit','amountCents'=>100000],['label'=>'Fortbildung','amountCents'=>300000]],
        'asOf'=>'2026-12-01T10:00:00.000Z'];
}
function reset_fixture() {
    $_GET=[]; $GLOBALS['cache']=[]; $GLOBALS['options']=[]; $GLOBALS['calls']=[]; $GLOBALS['income']=123400; $GLOBALS['year']='2026';
    $GLOBALS['response']=['status'=>200,'body'=>json_encode(fixture())];
}
function check($condition,$message) { if (!$condition) throw new RuntimeException($message); }
function run_case($name,$test) { reset_fixture(); $test(); echo 'PASS '.$name."\n"; }

run_case('public projection, identity, exact cents and category reconciliation',function(){
    $data=fixture(); $data['privateReceipt']='NEVER-PUBLISH';
    $clean=\AGBudgetTransparency\validate_budget($data,2026);
    check($clean['categories'][0]['label']==='Fortbildung','sort categories');
    check(!isset($clean['privateReceipt']),'strip unknown private fields');
    foreach (['spentCents'=>400000.0,'balanceCents'=>0,'availableCents'=>0,'year'=>2025,'name'=>'Other group','asOf'=>'invalid'] as $key=>$value) {
        $wrong=$data; $wrong[$key]=$value;
        check(\AGBudgetTransparency\validate_budget($wrong,2026)===null,'reject '.$key);
    }
    $data['categories'][0]['amountCents']=1;
    check(\AGBudgetTransparency\validate_budget($data,2026)===null,'reconcile categories');
});
run_case('fixed HTTPS GET without credentials, redirects or unbounded body and five-minute cache',function(){
    $result=\AGBudgetTransparency\fetch_budget(2026);
    check($result && !$result['stale'],'fetch');
    $call=$GLOBALS['calls'][0];
    check($call['url']==='https://budget.rpiblog.de/api/public/budget?year=2026','fixed endpoint');
    check($call['args']['cookies']===[] && $call['args']['redirection']===0 && $call['args']['sslverify']===true,'safe transport');
    check($call['args']['limit_response_size']===65536 && !isset($call['args']['headers']['Authorization']),'bounded anonymous transport');
    check($GLOBALS['cache']['agbt_v1_2026']['ttl']===300,'fresh TTL');
    check($GLOBALS['cache']['agbt_v1_2026_last']['ttl']===86400,'stale TTL');
    \AGBudgetTransparency\fetch_budget(2026);
    check(count($GLOBALS['calls'])===1 && !isset($GLOBALS['options']['agbt_v1_2026_lock']),'cache hit and lock release');
});
run_case('invalid years and query arrays never trigger remote requests or reflection',function(){
    foreach ([2025,2100,'2026',-1] as $year) check(\AGBudgetTransparency\fetch_budget($year)===null,'reject invalid year');
    $_GET['ag_budget_year']=['<script>bad</script>'];
    $html=\AGBudgetTransparency\render();
    check(strpos($html,'nicht verfügbar')!==false && strpos($html,'<script>')===false,'safe invalid UI');
    check(!$GLOBALS['calls'],'no request');
});
run_case('stale fallback is explicit and failure retries are limited',function(){
    \AGBudgetTransparency\fetch_budget(2026);
    unset($GLOBALS['cache']['agbt_v1_2026']);
    $GLOBALS['response']=new WP_Error;
    $result=\AGBudgetTransparency\fetch_budget(2026);
    check($result['stale']===true,'stale flag');
    $html=\AGBudgetTransparency\render();
    check(strpos($html,'überholt')!==false && strpos($html,'gespeicherter Stand')!==false,'visible stale notice');
    check(count($GLOBALS['calls'])===2,'retry backoff');
});
run_case('no cached data or invalid upstream response never fabricate zero spending',function(){
    $GLOBALS['response']=['status'=>200,'body'=>'{"schemaVersion":999}'];
    $html=\AGBudgetTransparency\render();
    check(strpos($html,'nicht erreichbar')!==false && strpos($html,'0,00 €')===false,'unavailable is not zero');
    check(!isset($GLOBALS['options']['agbt_v1_2026_lock']),'release after error');
});
run_case('a held refresh lock prevents stampedes; abandoned locks recover',function(){
    $GLOBALS['options']['agbt_v1_2026_lock']=time();
    check(\AGBudgetTransparency\fetch_budget(2026)===null && !$GLOBALS['calls'],'one fetch at a time');
    $GLOBALS['options']['agbt_v1_2026_lock']=time()-30;
    check(\AGBudgetTransparency\fetch_budget(2026)!==null && count($GLOBALS['calls'])===1,'recover lock');
});
run_case('HTML escapes category text and publishes no unknown fields; editorial personal income stays separate',function(){
    $data=fixture(); $data['categories'][0]['label']='<img src=x onerror=alert(1)>';
    $data['receipt']='NEVER-PUBLISH';
    $GLOBALS['response']=['status'=>200,'body'=>json_encode($data)];
    $html=\AGBudgetTransparency\render();
    check(strpos($html,'<img')===false && strpos($html,'&lt;img')!==false,'escape labels');
    check(strpos($html,'NEVER-PUBLISH')===false,'private fields stripped');
    check(strpos($html,'1.234,00 €')!==false && strpos($html,'1.000,00 €')!==false,'income and budget separate');
    check(strpos($html,'<details class="agbt-category"')!==false,'native accessible category controls');
});
run_case('overspending remains visible and the chart does not invent an available balance',function(){
    $data=fixture(); $data['creditedCents']=100000; $data['balanceCents']=-300000; $data['availableCents']=-310000;
    $GLOBALS['response']=['status'=>200,'body'=>json_encode($data)];
    $html=\AGBudgetTransparency\render();
    check(strpos($html,'-3.100,00 €')!==false && strpos($html,'übersteigen')!==false,'negative balance shown');
});
run_case('duplicate labels merge without losing cents and independent widgets have unique IDs',function(){
    $data=fixture(); $data['categories']=[['label'=>'123','amountCents'=>100000],['label'=>'123','amountCents'=>300000]];
    $clean=\AGBudgetTransparency\validate_budget($data,2026);
    check($clean['categories']===[['label'=>'123','amountCents'=>400000]],'merge duplicates');
    $one=\AGBudgetTransparency\render(); $two=\AGBudgetTransparency\render();
    preg_match('/id="([^"]+)budget"/',$one,$a); preg_match('/id="([^"]+)budget"/',$two,$b);
    check($a[1]!==$b[1],'unique IDs');
});
run_case('both standalone and existing Stadtrat shortcodes use the API renderer',function(){
    \AGBudgetTransparency\register_shortcodes();
    check(isset($GLOBALS['shortcodes']['ag_budget'],$GLOBALS['shortcodes']['stadtrat_budget']),'both shortcodes');
    check(is_callable($GLOBALS['shortcodes']['ag_budget']),'callable WordPress hook');
    \AGBudgetTransparency\assets();
    check($GLOBALS['style'][0]==='ag-budget-transparency','scoped local stylesheet');
});
run_case('German year boundaries select a separate annual account and never carry previous-year amounts',function(){
    \AGBudgetTransparency\fetch_budget(2026);
    $GLOBALS['year']='2027';
    $next=fixture(); $next['year']=2027; $next['creditedCents']=100000; $next['spentCents']=0;
    $next['reservedCents']=0; $next['balanceCents']=100000; $next['availableCents']=100000; $next['categories']=[];
    $GLOBALS['response']=['status'=>200,'body'=>json_encode($next)];
    $html=\AGBudgetTransparency\render();
    check($GLOBALS['year_timezone']==='Europe/Berlin','German funding year');
    check(strpos(end($GLOBALS['calls'])['url'],'year=2027')!==false,'separate annual request');
    check(strpos($html,'8.000,00 €')===false && strpos($html,'noch keine Ausgaben')!==false,'no previous-year carry');
});
echo "11 checks passed; no WordPress bootstrap, database or external network used.\n";
