<?php
/**
 * Plugin Name: AG-Budget · öffentliche Transparenz
 * Description: Jahresbudget und Ausgaben nach Kostenkategorien aus der öffentlichen AG-Finanzportal-API.
 * Version: 1.0.1
 * Requires at least: 6.4
 * Requires PHP: 7.4
 * License: MIT
 */
namespace AGBudgetTransparency;

defined('ABSPATH') || exit;

const VERSION = '1.0.1';
const API_URL = 'https://budget.rpiblog.de/api/public/budget';
const FIRST_YEAR = 2026;
const FRESH_SECONDS = 300;
const STALE_SECONDS = 86400;

function current_year() {
    return max(FIRST_YEAR, min(2099, (int) wp_date('Y', time(), new \DateTimeZone('Europe/Berlin'))));
}

// Rebuild the public projection; never cache the unfiltered remote response.
function validate_budget($input, $year) {
    if (!is_array($input) || ($input['schemaVersion'] ?? null) !== 1 || ($input['year'] ?? null) !== $year
        || !is_string($input['name'] ?? null) || strlen($input['name']) > 200
        || !preg_match('/piraten.*humanisten/iu', $input['name'])
        || !is_array($input['categories'] ?? null) || count($input['categories']) > 200
        || !is_string($input['asOf'] ?? null) || strlen($input['asOf']) > 40
        || !preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/D', $input['asOf'])
        || strtotime($input['asOf']) === false) return null;
    $budget = ['schemaVersion' => 1, 'year' => $year, 'name' => $input['name'], 'asOf' => $input['asOf']];
    foreach (['monthlyCents', 'creditedCents', 'spentCents', 'reservedCents', 'balanceCents', 'availableCents'] as $key) {
        $amount = $input[$key] ?? null;
        if (!is_int($amount) || abs($amount) > 1000000000
            || (!in_array($key, ['balanceCents', 'availableCents'], true) && $amount < 0)) return null;
        $budget[$key] = $amount;
    }
    if ($budget['balanceCents'] !== $budget['creditedCents'] - $budget['spentCents']
        || $budget['availableCents'] !== $budget['balanceCents'] - $budget['reservedCents']) return null;
    $categories = [];
    $sum = 0;
    foreach ($input['categories'] as $row) {
        if (!is_array($row) || !is_string($row['label'] ?? null) || trim($row['label']) === ''
            || strlen($row['label']) > 500 || !is_int($row['amountCents'] ?? null)
            || $row['amountCents'] <= 0 || $row['amountCents'] > 1000000000) return null;
        $label = trim($row['label']);
        $categories[$label] = ($categories[$label] ?? 0) + $row['amountCents'];
        $sum += $row['amountCents'];
    }
    if ($sum !== $budget['spentCents']) return null;
    arsort($categories, SORT_NUMERIC);
    $budget['categories'] = [];
    foreach ($categories as $label => $amount) $budget['categories'][] = ['label' => (string) $label, 'amountCents' => $amount];
    return $budget;
}

function cached_result($cached, $year, $stale) {
    if (!is_array($cached)) return null;
    $budget = validate_budget($cached, $year);
    return $budget ? ['budget' => $budget, 'stale' => $stale] : null;
}

function fetch_budget($year) {
    if (!is_int($year) || $year < FIRST_YEAR || $year > current_year()) return null;
    $key = 'agbt_v1_' . $year;
    $fresh = cached_result(get_transient($key), $year, false);
    if ($fresh) return $fresh;
    $stale = cached_result(get_transient($key . '_last'), $year, true);
    if (get_transient($key . '_retry')) return $stale;
    // A DB-backed lock also works when WordPress has no persistent object cache.
    $lock = $key . '_lock';
    $held = get_option($lock, 0);
    if ($held && (int) $held < time() - 15) delete_option($lock);
    if (!add_option($lock, time(), '', false)) return $stale;
    try {
        $response = wp_safe_remote_get(API_URL . '?year=' . $year, [
            'timeout' => 4, 'redirection' => 0, 'sslverify' => true,
            'limit_response_size' => 65536, 'cookies' => [],
            'headers' => ['Accept' => 'application/json'],
        ]);
        if (!is_wp_error($response) && wp_remote_retrieve_response_code($response) === 200) {
            $budget = validate_budget(json_decode(wp_remote_retrieve_body($response), true, 32), $year);
            if ($budget) {
                set_transient($key, $budget, FRESH_SECONDS);
                set_transient($key . '_last', $budget, STALE_SECONDS);
                delete_transient($key . '_retry');
                return ['budget' => $budget, 'stale' => false];
            }
        }
        set_transient($key . '_retry', 1, 60);
        return $stale;
    } finally {
        delete_option($lock);
    }
}

function euro($cents) {
    return number_format($cents / 100, 2, ',', '.') . ' €';
}

function personal_income() {
    // Preserve the existing editorial income figure; the API describes the group budget only.
    if (!function_exists('stp_budget')) return null;
    $existing = \stp_budget();
    $value = $existing['entschaedigung'] ?? null;
    return is_int($value) && $value >= 0 && $value <= 100000000 ? $value : null;
}

function render($attributes = []) {
    $year = current_year();
    $selected = $_GET['ag_budget_year'] ?? (is_array($attributes) ? ($attributes['year'] ?? (string) $year) : (string) $year);
    $valid = is_scalar($selected) && preg_match('/^\d{4}$/D', (string) $selected)
        && (int) $selected >= FIRST_YEAR && (int) $selected <= current_year();
    if ($valid) $year = (int) $selected;
    $id = wp_unique_id('agbt-');
    $result = $valid ? fetch_budget($year) : null;
    $palette = ['#c45400', '#285c7a', '#7351a6', '#22725c', '#9c3c68', '#8a651c'];
    ob_start();
    ?>
    <div class="agbt" id="<?php echo esc_attr($id); ?>budget" aria-labelledby="<?php echo esc_attr($id); ?>title">
      <header class="agbt-heading">
        <div><p class="agbt-eyebrow">PIRATEN &amp; Humanisten e.V.</p><h3 id="<?php echo esc_attr($id); ?>title">Was mit unserem Arbeitsbudget passiert.</h3></div>
        <form class="agbt-year" method="get" action="<?php echo esc_url(get_permalink()); ?>#<?php echo esc_attr($id); ?>budget">
          <label for="<?php echo esc_attr($id); ?>year">Förderjahr</label>
          <div><select id="<?php echo esc_attr($id); ?>year" name="ag_budget_year">
          <?php for ($option = current_year(); $option >= FIRST_YEAR; $option--): ?>
            <option value="<?php echo esc_attr($option); ?>" <?php selected($year, $option); ?>><?php echo esc_html($option); ?></option>
          <?php endfor; ?>
          </select><button type="submit">Anzeigen</button></div>
        </form>
      </header>
      <div class="agbt-origin">
        <p><strong>Mein geregelter Anteil am Budget der Bunten AG</strong></p>
        <p>Als Mitglied der Bunten AG, einer Ausschussgemeinschaft im Nürnberger Stadtrat, kann ich für meine Stadtratsarbeit einen geregelten Anteil am gemeinsamen Arbeitsbudget nutzen. Die Bunte AG besteht aus fünf Stadtratsmitgliedern. Die monatlichen Mittel werden mit <strong>1.000 € je Stadtratsmitglied</strong> verteilt; weitere <strong>368 € stehen für AG Allgemein</strong> zur Verfügung. Zusammen sind das <strong>5.368 € im Monat</strong>.</p>
        <p>Diese Übersicht zeigt den Anteil von PIRATEN &amp; Humanisten e.V., den ich innerhalb der Bunten AG für meine Arbeit nutzen kann. Es sind zweckgebundene Arbeitsmittel, getrennt von meiner persönlichen Aufwandsentschädigung.</p>
      </div>
      <?php if (!$result): ?>
        <p class="agbt-message" role="status"><?php echo $valid ? 'Die Budgetdaten sind gerade nicht erreichbar. Bitte später erneut versuchen.' : 'Dieses Förderjahr ist nicht verfügbar. Bitte ein Jahr aus der Auswahl wählen.'; ?></p>
      <?php else:
        $b = $result['budget'];
        $income = personal_income();
        $total = max($b['creditedCents'], $b['spentCents'] + $b['reservedCents'], 1);
        $segments = [];
        $legend = [];
        $position = 0;
        foreach ($b['categories'] as $index => $category) {
            $color = $palette[$index % count($palette)];
            $end = $position + $category['amountCents'] / $total * 100;
            $segments[] = $color . ' ' . sprintf('%.5F', $position) . '% ' . sprintf('%.5F', $end) . '%';
            $position = $end;
            $legend[] = ['label' => $category['label'], 'amount' => $category['amountCents'], 'color' => $color];
        }
        if ($b['reservedCents'] > 0) {
            $end = $position + $b['reservedCents'] / $total * 100;
            $segments[] = '#878078 ' . sprintf('%.5F', $position) . '% ' . sprintf('%.5F', $end) . '%';
            $position = $end;
            $legend[] = ['label' => 'Für offene Belege reserviert', 'amount' => $b['reservedCents'], 'color' => '#878078'];
        }
        $segments[] = '#ece9e3 ' . sprintf('%.5F', min(100, $position)) . '% 100%';
        $legend[] = ['label' => 'Noch verfügbar', 'amount' => max(0, $b['availableCents']), 'color' => '#ece9e3'];
        ?>
        <?php if ($result['stale']): ?><p class="agbt-message" role="status">Die Verbindung ist gerade unterbrochen. Gezeigt wird der letzte gespeicherte Stand; die Angaben können inzwischen überholt sein.</p><?php endif; ?>
        <div class="agbt-context">
          <?php if ($income !== null): ?><div><small>Aufwandsentschädigung · monatlich</small><strong><?php echo esc_html(euro($income)); ?></strong><p>Persönliches Einkommen als Stadtrat. Redaktionelle Angabe dieser Website.</p></div><?php endif; ?>
          <div><small>Mein Anteil am AG-Arbeitsbudget · monatlich</small><strong><?php echo esc_html(euro($b['monthlyCents'])); ?></strong><p>Geregelter Anteil von PIRATEN &amp; Humanisten e.V. innerhalb der Bunten AG.</p></div>
        </div>
        <section class="agbt-overview" aria-label="Jahresbudget im Überblick">
          <div class="agbt-main">
            <p class="agbt-eyebrow">Unser Anteil am Budget der Bunten AG · <?php echo esc_html($year); ?></p>
            <p class="agbt-total"><?php echo esc_html(euro($b['creditedCents'])); ?></p>
            <p class="agbt-total-label">dem Förderjahr zugeordnete Zuschüsse</p>
            <dl class="agbt-totals">
              <div><dt>Ausgegeben</dt><dd><?php echo esc_html(euro($b['spentCents'])); ?></dd></div>
              <div><dt>Für offene Belege reserviert</dt><dd><?php echo esc_html(euro($b['reservedCents'])); ?></dd></div>
              <div class="agbt-available"><dt>Noch verfügbar</dt><dd><?php echo esc_html(euro($b['availableCents'])); ?></dd></div>
            </dl>
            <?php if ($b['availableCents'] < 0): ?><p class="agbt-message">Die erfassten Ausgaben und Reservierungen übersteigen die zugeordneten Mittel.</p><?php endif; ?>
          </div>
          <div class="agbt-chart">
            <div class="agbt-donut" style="background: conic-gradient(<?php echo esc_attr(implode(', ', $segments)); ?>)" role="img" aria-label="<?php echo esc_attr('Budgetverteilung ' . $year . '. Ausgaben: ' . euro($b['spentCents']) . '. Alle Beträge stehen in der folgenden Übersicht.'); ?>">
              <div><small>Ausgaben <?php echo esc_html($year); ?></small><strong><?php echo esc_html(euro($b['spentCents'])); ?></strong><span><?php echo esc_html($b['creditedCents'] > 0 ? number_format($b['spentCents'] / $b['creditedCents'] * 100, 1, ',', '.') . ' % der Jahresmittel' : 'Noch keine Jahresmittel zugeordnet'); ?></span></div>
            </div>
            <ul class="agbt-legend"><?php foreach ($legend as $row): ?><li><i style="background:<?php echo esc_attr($row['color']); ?>" aria-hidden="true"></i><span><?php echo esc_html($row['label']); ?></span><strong><?php echo esc_html(euro($row['amount'])); ?></strong></li><?php endforeach; ?></ul>
          </div>
        </section>
        <section class="agbt-categories" aria-labelledby="<?php echo esc_attr($id); ?>categories">
          <div class="agbt-category-heading"><div><p class="agbt-eyebrow">Wofür die Mittel eingesetzt wurden</p><h4 id="<?php echo esc_attr($id); ?>categories">Ausgaben nach Kostenkategorie</h4></div><p>Kategorie öffnen und Anteil ansehen.</p></div>
          <?php if (!$b['categories']): ?><p>Für dieses Jahr sind noch keine Ausgaben einer Kategorie zugeordnet.</p><?php endif; ?>
          <?php foreach ($b['categories'] as $index => $category):
            $percent = $category['amountCents'] / max(1, $b['spentCents']) * 100;
            $color = $palette[$index % count($palette)]; ?>
            <details class="agbt-category" style="--agbt-category-color:<?php echo esc_attr($color); ?>">
              <summary><span class="agbt-category-name"><i aria-hidden="true"></i><?php echo esc_html($category['label']); ?></span><span class="agbt-category-value"><strong><?php echo esc_html(euro($category['amountCents'])); ?></strong><small><?php echo esc_html(number_format($percent, 1, ',', '.')); ?> % der Ausgaben</small></span><span class="agbt-toggle" aria-hidden="true">+</span></summary>
              <div class="agbt-category-detail"><p>Im Förderjahr <?php echo esc_html($year); ?> sind dieser Kostenkategorie <strong><?php echo esc_html(euro($category['amountCents'])); ?></strong> zugeordnet. Ihr Anteil an allen erfassten Ausgaben beträgt <?php echo esc_html(number_format($percent, 1, ',', '.')); ?> %.</p><div class="agbt-bar" aria-hidden="true"><span style="width:<?php echo esc_attr(sprintf('%.4F', min(100, $percent))); ?>%"></span></div><p>Die Kategoriesumme enthält nur den Anteil von PIRATEN &amp; Humanisten e.V., auch bei aufgeteilten Gemeinschaftsausgaben.</p></div>
            </details>
          <?php endforeach; ?>
        </section>
        <footer class="agbt-notes">
          <p><strong>Datenstand:</strong> <time datetime="<?php echo esc_attr($b['asOf']); ?>"><?php echo esc_html(wp_date('d.m.Y · H:i', strtotime($b['asOf']), new \DateTimeZone('Europe/Berlin'))); ?> Uhr</time><?php if ($result['stale']): ?> · gespeicherter Stand<?php endif; ?></p>
          <p>Automatisch aus dem Finanzportal; bis zu fünf Minuten zwischengespeichert. Die Zuordnung kann sich bei Korrekturen noch ändern. Es werden ausschließlich Kategoriesummen veröffentlicht, keine Rechnungen, Zahlungsempfänger oder Bankdaten.</p>
          <details><summary>Wie diese Übersicht zu lesen ist</summary><p>Das virtuelle Gruppenkonto zeigt den Anteil von PIRATEN &amp; Humanisten e.V. am gemeinsamen AG-Budget. Zuschüsse werden ihrem Förderjahr zugeordnet; der Monat der Bankzahlung kann davon abweichen. Ausgaben folgen dem Buchungsjahr. Offene Belege reservieren zusätzlich Budget. Nicht ausgegebene Jahresmittel werden nicht ins nächste Jahr übertragen und müssen zurückgezahlt werden. Die Übersicht ist kein Kontostand des gesamten Bankkontos und keine abschließende Förderprüfung.</p></details>
          <p><a href="<?php echo esc_url(API_URL . '?year=' . $year); ?>">Öffentliche Daten für <?php echo esc_html($year); ?> ansehen ↗</a></p>
        </footer>
      <?php endif; ?>
    </div>
    <?php
    return ob_get_clean();
}

function register_shortcodes() {
    add_shortcode('ag_budget', __NAMESPACE__ . '\\render');
    if (shortcode_exists('stadtrat_budget')) add_shortcode('stadtrat_budget', __NAMESPACE__ . '\\render');
}
function assets() {
    wp_enqueue_style('ag-budget-transparency', plugins_url('assets/budget.css', __FILE__), [], VERSION);
}
add_action('init', __NAMESPACE__ . '\\register_shortcodes', 99);
add_action('wp_enqueue_scripts', __NAMESPACE__ . '\\assets', 20);
